"""
Re-fetch Outlook attachments from Microsoft Graph for EmailLog rows missing metadata.

Targets outlook rows with empty ``attachments`` JSON (regression from delta sync).
"""

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from apps.email_sync.models import EmailLog
from apps.email_sync.services.outlook_service import OutlookService
from core.enums import EmailProviderChoice


class Command(BaseCommand):
    help = "Backfill Outlook attachment metadata and S3 uploads for emails with empty attachments."

    def add_arguments(self, parser):
        parser.add_argument(
            "--ids",
            nargs="*",
            type=int,
            help="Optional EmailLog primary keys to process.",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="List candidate rows without calling Graph or S3.",
        )
        parser.add_argument(
            "--limit",
            type=int,
            default=0,
            help="Max rows to process (0 = no limit).",
        )

    def handle(self, *args, **options):
        ids = options.get("ids") or []
        dry_run = options["dry_run"]
        limit = int(options["limit"] or 0)

        qs = EmailLog.objects.filter(
            provider=EmailProviderChoice.OUTLOOK,
            attachments=[],
        ).order_by("-id")
        if ids:
            qs = qs.filter(pk__in=ids)

        if limit > 0:
            qs = qs[:limit]

        total = qs.count()
        self.stdout.write(f"Found {total} Outlook email(s) with empty attachments.")

        if dry_run:
            for row in qs.iterator(chunk_size=200):
                self.stdout.write(f"  would process id={row.pk} message_id={row.message_id}")
            return

        user = get_user_model().objects.filter(is_superuser=True).first()
        if not user:
            user = get_user_model().objects.order_by("id").first()
        if not user:
            self.stderr.write("No user found to initialize OutlookService.")
            return

        service = OutlookService(user=user)
        enriched = 0
        skipped = 0
        failed = 0

        for row in qs.iterator(chunk_size=100):
            try:
                if service._sync_attachments_for_email_log(row):
                    enriched += 1
                    self.stdout.write(self.style.SUCCESS(f"enriched id={row.pk}"))
                else:
                    skipped += 1
            except Exception as exc:
                failed += 1
                self.stderr.write(f"failed id={row.pk}: {exc}")

        self.stdout.write(
            self.style.SUCCESS(
                f"Done. enriched={enriched} skipped={skipped} failed={failed} total={total}"
            )
        )
