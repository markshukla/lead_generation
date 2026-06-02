"""
Link existing EmailLog rows to candidates using stored sender/recipient fields.
"""

from django.conf import settings
from django.core.management.base import BaseCommand

from apps.email_sync.models import EmailLog
from apps.email_sync.services.candidate_email_matcher import CandidateEmailMatcher
from apps.email_sync.utils.email_identity import (
    extract_stored_row_participant_emails,
    resolve_message_direction,
)


class Command(BaseCommand):
    help = "Backfill EmailLog.candidate, direction, and mailbox from stored address fields."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Report changes without saving.",
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        chunk_size = getattr(settings, "EMAIL_SYNC_BACKFILL_CHUNK_SIZE", 500)
        mailbox = (getattr(settings, "OUTLOOK_MAILBOX", "") or "").strip()

        matcher = CandidateEmailMatcher()
        matcher.load_index()

        updated = 0
        linked = 0
        qs = EmailLog.objects.all().order_by("id")
        total = qs.count()
        self.stdout.write(f"Processing {total} email logs (chunk={chunk_size})...")

        batch: list[EmailLog] = []
        for log in qs.iterator(chunk_size=chunk_size):
            participants = extract_stored_row_participant_emails(
                sender=log.sender,
                recipient=log.recipient,
                cc=log.cc,
                bcc=log.bcc,
            )
            candidate = matcher.match_candidate(participants)
            direction = resolve_message_direction(sender_email=log.sender)

            changed = False
            if candidate and log.candidate_id != candidate.pk:
                log.candidate = candidate
                linked += 1
                changed = True
            if log.direction != direction:
                log.direction = direction
                changed = True
            if mailbox and log.mailbox != mailbox:
                log.mailbox = mailbox
                changed = True

            if changed:
                updated += 1
                batch.append(log)

            if len(batch) >= chunk_size:
                if not dry_run:
                    EmailLog.objects.bulk_update(
                        batch,
                        ["candidate", "direction", "mailbox", "updated_at"],
                        batch_size=chunk_size,
                    )
                batch.clear()

        if batch and not dry_run:
            EmailLog.objects.bulk_update(
                batch,
                ["candidate", "direction", "mailbox", "updated_at"],
                batch_size=chunk_size,
            )

        self.stdout.write(
            self.style.SUCCESS(
                f"Done. updated={updated} newly_linked={linked} dry_run={dry_run}"
            )
        )
