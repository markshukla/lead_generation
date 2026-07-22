"""
Permanently purge soft-deleted jobs whose retention window has elapsed.

Usage:
    python manage.py purge_expired_deleted_jobs
    python manage.py purge_expired_deleted_jobs --limit 50
"""

from django.core.management.base import BaseCommand

from apps.jobs.constants.retention import (
    JobSoftDeleteRetentionPolicy,
    get_job_soft_delete_retention_days,
    is_retention_enabled,
)
from apps.jobs.services.job_service import purge_expired_soft_deleted_jobs


class Command(BaseCommand):
    help = "Hard-delete soft-deleted jobs past the configured retention period."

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

        days = get_job_soft_delete_retention_days()
        limit = options.get("limit")
        purged = purge_expired_soft_deleted_jobs(limit=limit)
        self.stdout.write(
            self.style.SUCCESS(
                f"Purged {purged} soft-deleted job(s) older than {days} day(s)."
            )
        )
