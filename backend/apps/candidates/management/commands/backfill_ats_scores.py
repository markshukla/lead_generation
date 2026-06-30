"""
Backfill job-link ATS scores for existing candidate_job_corelation rows.
"""

from django.core.management.base import BaseCommand

from apps.candidates.choices import CandidateJobStage
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.candidates.ats.manager import persist_job_link_ats_score


class Command(BaseCommand):
    help = "Backfill candidate_job_corelation ATS scores."

    def add_arguments(self, parser):
        parser.add_argument(
            "--batch-size",
            type=int,
            default=200,
            help="Number of records to process per batch log line.",
        )

    def handle(self, *args, **options):
        batch_size = options["batch_size"]
        link_count = 0

        links = (
            CandidateJobCorelation.objects.filter(is_active=True)
            .exclude(stage=CandidateJobStage.WITHDRAWN)
            .select_related("candidate", "job_description")
            .iterator(chunk_size=batch_size)
        )
        for link in links:
            if link.candidate_id and link.job_description_id:
                persist_job_link_ats_score(
                    link,
                    candidate=link.candidate,
                    job=link.job_description,
                    trigger="backfill",
                )
                link_count += 1
                if link_count % batch_size == 0:
                    self.stdout.write(f"Backfilled {link_count} job links...")

        self.stdout.write(
            self.style.SUCCESS(f"Done. Backfilled {link_count} job links.")
        )
