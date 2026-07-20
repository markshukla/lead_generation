"""
Recover bulk email recipients stuck in ``sending`` and refresh batch status.
"""

from django.core.management.base import BaseCommand

from apps.email_sync.models import BulkEmailBatch
from apps.email_sync.services.bulk_email_batch_service import BulkEmailBatchService


class Command(BaseCommand):
    help = "Recover stale bulk email recipients stuck in sending and refresh batch counts."

    def add_arguments(self, parser):
        parser.add_argument("--batch-id", type=int, help="Recover only this batch id.")
        parser.add_argument(
            "--older-than-seconds",
            type=int,
            default=None,
            help="Only recover rows idle longer than N seconds (default: BULK_EMAIL_STALE_SENDING_SECONDS).",
        )
        parser.add_argument(
            "--force",
            action="store_true",
            help="Recover all orphaned sending rows immediately (ignore age threshold).",
        )

    def handle(self, *args, **options):
        batch_id = options.get("batch_id")
        recovered = BulkEmailBatchService.recover_stale_sending_recipients(
            batch_id=batch_id,
            older_than_seconds=options.get("older_than_seconds"),
            force=options["force"],
        )
        scope = f"batch {batch_id}" if batch_id else "all batches"
        self.stdout.write(self.style.SUCCESS(f"Recovered {recovered} stale sending recipient(s) for {scope}."))

        qs = BulkEmailBatch.objects.all()
        if batch_id:
            qs = qs.filter(pk=batch_id)
        for batch in qs.order_by("id"):
            self.stdout.write(
                f"  batch {batch.pk}: status={batch.status} "
                f"sent={batch.sent_count} failed={batch.failed_count} skipped={batch.skipped_count}"
            )
