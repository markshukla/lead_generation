"""
Backfill missing candidate resume_raw_text from stored resume files.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from django.core.management.base import BaseCommand
from django.db import transaction

from apps.candidates.ats.text_sources import sync_candidate_resume_text
from apps.candidates.models import Candidate
from apps.candidates.services.candidate_short_summary import (
    build_rules_summary_projects,
    refresh_candidate_short_summary,
)


@dataclass
class BackfillStats:
    scanned: int = 0
    eligible: int = 0
    recovered: int = 0
    short_summaries_regenerated: int = 0
    projects_extracted: int = 0
    skipped_no_resume: int = 0
    skipped_missing_resume: int = 0
    failed_extraction: int = 0
    failed_summary_refresh: int = 0
    skipped_already_populated: int = 0
    errors: list[str] = field(default_factory=list)


class Command(BaseCommand):
    help = (
        "Recover missing candidate resume_raw_text from stored resumes and "
        "regenerate short_summary safely."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Simulate extraction and summary refresh without saving any database changes.",
        )
        parser.add_argument(
            "--force",
            action="store_true",
            help=(
                "Also regenerate short_summary for candidates whose resume_raw_text is "
                "already populated. Existing resume_raw_text is not overwritten."
            ),
        )
        parser.add_argument(
            "--with-ai",
            action="store_true",
            help="Call Gemini while regenerating short summaries. Default uses rules only.",
        )
        parser.add_argument(
            "--candidate-id",
            action="append",
            dest="candidate_ids",
            type=int,
            help="Process only the given candidate id. Can be passed multiple times.",
        )
        parser.add_argument(
            "--limit",
            type=int,
            default=None,
            help="Process at most N candidates after filtering.",
        )
        parser.add_argument(
            "--batch-size",
            type=int,
            default=100,
            help="Iterator chunk size and progress log interval.",
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        force = options["force"]
        use_ai = options["with_ai"]
        batch_size = options["batch_size"]
        limit = options["limit"]
        candidate_ids = options.get("candidate_ids") or []

        stats = BackfillStats()
        queryset = Candidate.objects.filter(is_active=True).order_by("id")
        if candidate_ids:
            queryset = queryset.filter(pk__in=candidate_ids)
        if limit:
            queryset = queryset[:limit]

        mode = "DRY RUN" if dry_run else "LIVE RUN"
        self.stdout.write(f"Starting candidate resume text backfill ({mode})")

        for candidate in queryset.iterator(chunk_size=batch_size):
            stats.scanned += 1
            self._process_candidate(
                candidate,
                stats=stats,
                dry_run=dry_run,
                force=force,
                use_ai=use_ai,
            )
            if stats.scanned % batch_size == 0:
                self.stdout.write(
                    "Scanned {scanned} | recovered {recovered} | summaries {summaries}".format(
                        scanned=stats.scanned,
                        recovered=stats.recovered,
                        summaries=stats.short_summaries_regenerated,
                    )
                )

        self._print_summary(stats=stats, dry_run=dry_run)

    def _process_candidate(
        self,
        candidate: Candidate,
        *,
        stats: BackfillStats,
        dry_run: bool,
        force: bool,
        use_ai: bool,
    ) -> None:
        raw_present = bool((candidate.resume_raw_text or "").strip())
        if raw_present and not force:
            stats.skipped_already_populated += 1
            return

        stats.eligible += 1

        try:
            with transaction.atomic():
                if raw_present:
                    refreshed = refresh_candidate_short_summary(candidate, use_ai=use_ai)
                else:
                    if not candidate.resume:
                        stats.eligible -= 1
                        stats.skipped_no_resume += 1
                        if dry_run:
                            transaction.set_rollback(True)
                        return
                    outcome = sync_candidate_resume_text(candidate, force_from_file=True)
                    if outcome.get("status") not in (
                        "document_ok",
                        "ai_recovery_ok",
                        "document_only_rules_weak",
                    ):
                        if outcome.get("extract_storage_missing"):
                            stats.skipped_missing_resume += 1
                        else:
                            stats.failed_extraction += 1
                            stats.errors.append(
                                self._format_error(
                                    candidate,
                                    outcome.get("extraction_error")
                                    or outcome.get("ai_recovery_error")
                                    or "resume text unavailable",
                                )
                            )
                        if dry_run:
                            transaction.set_rollback(True)
                        return
                    stats.recovered += 1
                    refreshed = refresh_candidate_short_summary(candidate, use_ai=use_ai)

                if refreshed:
                    stats.short_summaries_regenerated += 1
                else:
                    stats.failed_summary_refresh += 1
                    stats.errors.append(
                        self._format_error(candidate, "short_summary was not generated")
                    )

                if build_rules_summary_projects(candidate):
                    stats.projects_extracted += 1

                if dry_run:
                    transaction.set_rollback(True)
        except Exception as exc:
            stats.failed_extraction += 1
            stats.errors.append(self._format_error(candidate, str(exc)))

    def _print_summary(self, *, stats: BackfillStats, dry_run: bool) -> None:
        summary_lines = [
            f"Dry run: {'yes' if dry_run else 'no'}",
            f"Candidates scanned: {stats.scanned}",
            f"Candidates eligible: {stats.eligible}",
            f"Resume text recovered: {stats.recovered}",
            f"Short summaries regenerated: {stats.short_summaries_regenerated}",
            f"Projects extracted: {stats.projects_extracted}",
            f"Skipped already populated: {stats.skipped_already_populated}",
            f"Skipped no resume attached: {stats.skipped_no_resume}",
            f"Skipped missing stored resume: {stats.skipped_missing_resume}",
            f"Failed extraction: {stats.failed_extraction}",
            f"Failed summary refresh: {stats.failed_summary_refresh}",
        ]

        self.stdout.write("")
        for line in summary_lines:
            self.stdout.write(line)

        if stats.errors:
            self.stdout.write("")
            self.stdout.write("Errors:")
            for item in stats.errors:
                self.stdout.write(f"- {item}")

        self.stdout.write("")
        self.stdout.write(
            self.style.SUCCESS(
                "Candidate resume text backfill completed."
            )
        )

    @staticmethod
    def _format_error(candidate: Candidate, message: str) -> str:
        return f"candidate_id={candidate.pk} name={candidate.full_name!r} error={message}"
