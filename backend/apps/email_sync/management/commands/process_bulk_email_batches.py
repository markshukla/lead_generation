"""
Process queued bulk email batches (cron / worker entry point).
"""

from django.core.management.base import BaseCommand

from apps.email_sync import selectors as email_selectors
from apps.email_sync.models import BulkEmailBatch
from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor


class Command(BaseCommand):
    help = "Process queued bulk email batches."

    def add_arguments(self, parser):
        parser.add_argument("--batch-id", type=int, help="Process a single batch id.")
        parser.add_argument("--limit", type=int, default=200, help="Max recipients per batch per run.")
        parser.add_argument("--max-batches", type=int, default=10, help="Max batches to process per run.")

    def handle(self, *args, **options):
        batch_id = options.get("batch_id")
        limit = options["limit"]
        max_batches = options["max_batches"]

        if batch_id:
            batches = [BulkEmailBatch.objects.select_related("created_by").filter(pk=batch_id).first()]
        else:
            batches = list(email_selectors.list_queued_bulk_email_batches(limit=max_batches))

        total_processed = 0
        for batch in batches:
            if batch is None:
                self.stderr.write(f"Batch {batch_id} not found.")
                continue
            processor = BulkEmailBatchProcessor(user=batch.created_by)
            processed = processor.process(batch_id=batch.pk, limit=limit)
            total_processed += processed
            self.stdout.write(f"Batch {batch.pk}: processed {processed} recipient(s).")

        self.stdout.write(self.style.SUCCESS(f"Done. Processed {total_processed} recipient(s)."))
