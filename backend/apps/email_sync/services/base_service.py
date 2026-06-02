"""
Base Email Service
==================
Defines the core business logic interface for email synchronization.
"""

import logging
from typing import Any, Dict, List, Optional, Tuple

from django.conf import settings
from django.db import transaction

from apps.email_sync import selectors as email_selectors
from apps.email_sync.models import EmailLog

logger = logging.getLogger(__name__)


class BaseEmailService:
    """Abstract base service for parsing, sending, and processing emails."""

    provider_name = "generic"

    def fetch_emails(self, **kwargs) -> List[Dict[str, Any]]:
        """Fetch emails from the provider. Must be implemented by subclasses."""
        raise NotImplementedError("Subclasses must implement fetch_emails.")

    def send_email(self, recipient: str, subject: str, body: str, **kwargs) -> bool:
        """Send an email via the provider. Must be implemented by subclasses."""
        raise NotImplementedError("Subclasses must implement send_email.")

    def parse_payload(self, raw_payload: Any) -> Dict[str, Any]:
        """Normalize the provider's raw payload into a standard dict."""
        raise NotImplementedError("Subclasses must implement parse_payload.")

    @transaction.atomic
    def process_email(self, parsed_data: Dict[str, Any]) -> Tuple[Optional[EmailLog], bool]:
        """
        Processes normalized email data and saves it to the database as an EmailLog.

        Returns ``(email_log, created)`` where ``created`` is True only for newly inserted rows.
        """
        message_id = parsed_data.get("message_id")
        if not message_id:
            logger.warning("[%s] Cannot process email missing message_id.", self.provider_name)
            return None, False

        existing_log = email_selectors.get_email_log_by_message_id(message_id=message_id)
        if existing_log:
            logger.info("[%s] EmailLog %s already exists.", self.provider_name, message_id)
            return existing_log, False

        create_data = {k: v for k, v in parsed_data.items() if not k.startswith("_")}
        create_data["provider"] = self.provider_name

        email_log, created = EmailLog.objects.get_or_create(
            message_id=message_id,
            defaults=create_data,
        )
        if not created:
            logger.info("[%s] EmailLog %s already exists.", self.provider_name, message_id)
            return email_log, False
        logger.info("[%s] Created new EmailLog: %s", self.provider_name, email_log.id)
        return email_log, True

    @transaction.atomic
    def bulk_process_emails(self, parsed_list: List[Dict[str, Any]]) -> Tuple[int, int, int]:
        """
        Insert or update EmailLog rows in bulk.

        Returns ``(created_count, updated_count, skipped_count)``.
        """
        if not parsed_list:
            return 0, 0, 0

        batch_size = getattr(settings, "BULK_CREATE_BATCH_SIZE", 100)
        message_ids = [p["message_id"] for p in parsed_list if p.get("message_id")]
        if not message_ids:
            return 0, 0, len(parsed_list)

        existing_by_id = {
            log.message_id: log
            for log in EmailLog.objects.filter(message_id__in=message_ids)
        }

        to_create: List[EmailLog] = []
        to_update: List[EmailLog] = []
        skipped = 0

        update_fields = [
            "subject",
            "body_text",
            "sent_at",
            "recipient",
            "cc",
            "bcc",
            "sender",
            "lead",
            "candidate",
            "thread",
            "direction",
            "mailbox",
            "internet_message_id",
            "in_reply_to",
            "references",
            "conversation_id",
            "is_read",
            "sync_version",
            "metadata",
            "updated_at",
        ]

        for parsed in parsed_list:
            message_id = parsed.get("message_id")
            if not message_id:
                skipped += 1
                continue

            row_data = {k: v for k, v in parsed.items() if not str(k).startswith("_")}
            row_data["provider"] = self.provider_name

            existing = existing_by_id.get(message_id)
            if existing:
                changed = False
                for field in update_fields:
                    if field == "updated_at":
                        continue
                    new_val = row_data.get(field)
                    if field == "sync_version" and existing.pk:
                        new_val = (existing.sync_version or 0) + 1
                    if new_val is not None and getattr(existing, field) != new_val:
                        setattr(existing, field, new_val)
                        changed = True
                if changed:
                    to_update.append(existing)
                else:
                    skipped += 1
            else:
                to_create.append(EmailLog(**row_data))

        created = 0
        if to_create:
            EmailLog.objects.bulk_create(
                to_create,
                ignore_conflicts=True,
                batch_size=batch_size,
            )
            created = len(to_create)

        updated = 0
        if to_update:
            EmailLog.objects.bulk_update(to_update, update_fields, batch_size=batch_size)
            updated = len(to_update)

        return created, updated, skipped

    def bulk_delete_by_message_ids(self, message_ids: List[str]) -> int:
        """Remove email logs for Graph @removed delta items."""
        if not message_ids:
            return 0
        qs = EmailLog.objects.filter(message_id__in=message_ids)
        count, _ = qs.delete()
        return count
