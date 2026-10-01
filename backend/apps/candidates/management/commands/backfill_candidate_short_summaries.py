"""
Backfill persisted short_summary for existing candidates.
"""

from django.core.management.base import BaseCommand

from apps.candidates.models import Candidate
from apps.candidates.services.candidate_short_summary import (
    _append_projects_to_summary,
    build_rules_summary_projects,
    build_summary_input_payload,
    generate_ai_short_summary,
    has_short_summary_inputs,
    refresh_candidate_short_summary,
    build_rules_short_summary,
)


class Command(BaseCommand):
    help = "Generate short_summary for candidates that have summary inputs but no persisted summary."

    def add_arguments(self, parser):
        parser.add_argument(
            "--force",
            action="store_true",
            help="Regenerate even when short_summary is already set.",
        )
        parser.add_argument(
            "--with-ai",
            action="store_true",
            help="Call Gemini during backfill (slow). Default uses rules-only summaries.",
        )
        parser.add_argument(
            "--batch-size",
            type=int,
            default=100,
            help="Log progress every N candidates.",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Simulate summary generation without saving any database changes.",
        )

    def _preview_short_summary(self, candidate, *, use_ai: bool) -> str | None:
        payload = build_summary_input_payload(candidate)
        summary = generate_ai_short_summary(candidate, payload) if use_ai else None
        if not summary:
            summary = build_rules_short_summary(candidate)
        else:
            summary = _append_projects_to_summary(summary, build_rules_summary_projects(candidate))
        return summary

    def handle(self, *args, **options):
        force = options["force"]
        use_ai = options["with_ai"]
        batch_size = options["batch_size"]
        dry_run = options["dry_run"]
        processed = 0
        updated = 0

        if dry_run:
            self.stdout.write(self.style.WARNING("DRY RUN — no database writes will be performed."))

        qs = Candidate.objects.filter(is_active=True).order_by("id")
        for candidate in qs.iterator(chunk_size=batch_size):
            if not has_short_summary_inputs(candidate):
                continue
            if not force and (candidate.short_summary or "").strip():
                continue
            processed += 1
            if dry_run:
                preview = self._preview_short_summary(candidate, use_ai=use_ai)
                if preview:
                    updated += 1
                    has_projects = "Notable projects include" in preview
                    self.stdout.write(
                        f"  [dry-run] id={candidate.pk} {candidate.full_name!r} "
                        f"len={len(preview)} projects={has_projects}"
                    )
            elif refresh_candidate_short_summary(candidate, use_ai=use_ai):
                updated += 1
            if processed % batch_size == 0:
                self.stdout.write(f"Processed {processed}, updated {updated}...")

        suffix = " (dry run, no writes)" if dry_run else ""
        self.stdout.write(
            self.style.SUCCESS(
                f"Done. Processed {processed} candidate(s), updated {updated} short summary(ies).{suffix}"
            )
        )
