"""
Backfill persisted short_summary for existing candidates.
"""

from django.core.management.base import BaseCommand

from apps.candidates.models import Candidate
from apps.candidates.services.candidate_short_summary import (
    has_short_summary_inputs,
    refresh_candidate_short_summary,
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

    def handle(self, *args, **options):
        force = options["force"]
        use_ai = options["with_ai"]
        batch_size = options["batch_size"]
        processed = 0
        updated = 0

        qs = Candidate.objects.filter(is_active=True).order_by("id")
        for candidate in qs.iterator(chunk_size=batch_size):
            if not has_short_summary_inputs(candidate):
                continue
            if not force and (candidate.short_summary or "").strip():
                continue
            processed += 1
            if refresh_candidate_short_summary(candidate, use_ai=use_ai):
                updated += 1
            if processed % batch_size == 0:
                self.stdout.write(f"Processed {processed}, updated {updated}...")

        self.stdout.write(
            self.style.SUCCESS(
                f"Done. Processed {processed} candidate(s), updated {updated} short summary(ies)."
            )
        )
