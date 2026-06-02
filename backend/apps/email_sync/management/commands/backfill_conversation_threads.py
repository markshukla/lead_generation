"""
Build ConversationThread rows and link EmailLog.thread for existing messages.
"""

from django.conf import settings
from django.core.management.base import BaseCommand
from apps.email_sync.models import EmailLog
from apps.email_sync.services.thread_aggregate import ThreadAggregateService
from apps.email_sync.services.thread_resolver import ThreadResolver
from apps.email_sync.utils.email_identity import resolve_message_direction
from core.enums import EmailProviderChoice


class Command(BaseCommand):
    help = "Backfill ConversationThread and EmailLog.thread for linked candidate emails."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Report without saving.")

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        chunk_size = getattr(settings, "EMAIL_SYNC_BACKFILL_CHUNK_SIZE", 500)
        mailbox = (getattr(settings, "OUTLOOK_MAILBOX", "") or "").strip()

        resolver = ThreadResolver()
        candidate_ids = list(
            EmailLog.objects.filter(candidate_id__isnull=False)
            .values_list("candidate_id", flat=True)
            .distinct()
        )
        resolver.preload_for_candidates(candidate_ids)

        linked = 0
        thread_ids: set[int] = set()
        qs = (
            EmailLog.objects.filter(candidate_id__isnull=False)
            .select_related("candidate")
            .order_by("sent_at", "id")
        )
        total = qs.count()
        self.stdout.write(f"Processing {total} candidate-linked emails...")

        batch: list[EmailLog] = []
        for log in qs.iterator(chunk_size=chunk_size):
            if not log.candidate_id:
                continue
            direction = resolve_message_direction(sender_email=log.sender)
            if log.direction != direction:
                log.direction = direction
            if mailbox and log.mailbox != mailbox:
                log.mailbox = mailbox
            if not log.provider:
                log.provider = EmailProviderChoice.OUTLOOK

            thread = resolver.resolve_or_create_thread(
                candidate=log.candidate,
                mailbox=log.mailbox or mailbox,
                provider=log.provider,
                subject=log.subject,
                sent_at=log.sent_at,
                body_preview=(log.body_text or "")[:500],
                direction=log.direction,
                internet_message_id=log.internet_message_id or "",
                in_reply_to=log.in_reply_to or "",
                references=log.references or "",
                conversation_id=log.conversation_id or "",
            )
            if thread and log.thread_id != thread.pk:
                log.thread = thread
                linked += 1
                thread_ids.add(thread.pk)
                batch.append(log)

            if len(batch) >= chunk_size:
                if not dry_run:
                    EmailLog.objects.bulk_update(
                        batch,
                        ["thread", "direction", "mailbox", "provider", "updated_at"],
                        batch_size=chunk_size,
                    )
                batch.clear()

        if batch and not dry_run:
            EmailLog.objects.bulk_update(
                batch,
                ["thread", "direction", "mailbox", "provider", "updated_at"],
                batch_size=chunk_size,
            )

        if not dry_run and thread_ids:
            ThreadAggregateService.refresh_threads(thread_ids=thread_ids)

        self.stdout.write(
            self.style.SUCCESS(
                f"Done. linked={linked} threads_refreshed={len(thread_ids)} dry_run={dry_run}"
            )
        )
