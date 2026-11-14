"""
Report soft-deleted jobs whose retention window has elapsed.

Usage:
    python manage.py purge_expired_deleted_jobs
    python manage.py purge_expired_deleted_jobs --limit 50
"""

from django.core.management.base import BaseCommand

from apps.jobs.constants.retention import (
    JobSoftDeleteRetentionPolicy,
    is_retention_enabled,
)


class Command(BaseCommand):
    help = "Retention purge is disabled by preservation policy; command reports 0 purged."

    def add_arguments(self, parser):
        parser.add_argument(
            "--limit",
            type=int,
            default=None,
            help="Maximum number of jobs to purge in this run.",
        )

    def handle(self, *args, **options):
        if not is_retention_enabled():
            policy = JobSoftDeleteRetentionPolicy.from_settings()
            self.stdout.write(
                self.style.WARNING(
                    f"Retention is disabled ({policy.name} policy). Nothing purged."
                )
            )
            return

        self.stdout.write(
            self.style.WARNING(
                "Permanent purge is disabled by preservation policy. Nothing purged."
            )
        )
