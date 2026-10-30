"""
Base Email Service
==================
Defines the core business logic interface for email synchronization.
"""

import logging
from typing import Any, Dict, List, Optional, Tuple

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.email_sync import selectors as email_selectors
from apps.email_sync.models import EmailLog
from apps.email_sync.services.bulk_email_result import BulkEmailProcessResult
from apps.email_sync.utils.email_revision import (
    append_content_revision,
    compute_content_hash,
    init_sync_metadata,
)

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
    def bulk_process_emails(self, parsed_list: List[Dict[str, Any]]) -> BulkEmailProcessResult:
        """
        Insert or update EmailLog rows in bulk.

        Preserves prior subject/body in ``metadata.revisions`` when content changes.
        """
        result = BulkEmailProcessResult()
        if not parsed_list:
            return result

        batch_size = getattr(settings, "BULK_CREATE_BATCH_SIZE", 100)
        max_revisions = getattr(settings, "EMAIL_SYNC_MAX_REVISIONS", 20)
        message_ids = [p["message_id"] for p in parsed_list if p.get("message_id")]
        if not message_ids:
            result.skipped = len(parsed_list)
            return result

        existing_by_id = {
            log.message_id: log
            for log in EmailLog.objects.filter(message_id__in=message_ids)
        }

        to_create: List[EmailLog] = []
        to_update: List[EmailLog] = []
        create_message_ids: List[str] = []
        now = timezone.now()

        update_fields = [
            "subject",
            "body_text",
            "attachments",
            "sent_at",
            "recipient",
            "cc",
            "bcc",
            "sender",
            "client",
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
                result.skipped += 1
                continue

            row_data = {k: v for k, v in parsed.items() if not str(k).startswith("_")}
            row_data["provider"] = self.provider_name
            new_hash = compute_content_hash(row_data)

            existing = existing_by_id.get(message_id)
            if existing:
                old_hash = (existing.metadata or {}).get("content_hash")
                if old_hash is None:
                    content_changed = False
                else:
                    content_changed = old_hash != new_hash

                meta = dict(existing.metadata or {})
                if content_changed:
                    meta = append_content_revision(
                        meta,
                        existing,
                        max_revisions=max_revisions,
                    )
                    meta["content_hash"] = new_hash
                elif "content_hash" not in meta:
                    meta["content_hash"] = new_hash

                changed = False
                if meta != (existing.metadata or {}):
                    existing.metadata = meta
                    changed = True

                for field in update_fields:
                    if field in {"updated_at", "sync_version", "metadata"}:
                        continue
                    new_val = row_data.get(field)
                    if new_val is None:
                        continue
                    if getattr(existing, field) != new_val:
                        setattr(existing, field, new_val)
                        changed = True

                if content_changed:
                    existing.sync_version = (existing.sync_version or 0) + 1
                    changed = True

                if changed:
                    existing.updated_at = now
                    to_update.append(existing)
                    result.updated += 1
                    result.updated_ids.append(existing.pk)
                    if content_changed:
                        result.content_changed += 1
                        result.content_changed_ids.append(existing.pk)
                else:
                    result.skipped += 1
            else:
                row_data["metadata"] = init_sync_metadata(row_data, synced_at=now)
                to_create.append(EmailLog(**row_data))
                create_message_ids.append(message_id)

        if to_create:
            EmailLog.objects.bulk_create(
                to_create,
                ignore_conflicts=True,
                batch_size=batch_size,
            )
            result.created = len(to_create)
            if create_message_ids:
                result.created_ids = list(
                    EmailLog.objects.filter(message_id__in=create_message_ids).values_list("id", flat=True)
                )

        if to_update:
            EmailLog.objects.bulk_update(to_update, update_fields, batch_size=batch_size)

        return result

    def bulk_delete_by_message_ids(self, message_ids: List[str]) -> int:
        """Remove email logs for Graph @removed delta items."""
        if not message_ids:
            return 0
        qs = EmailLog.objects.filter(message_id__in=message_ids)
        count, _ = qs.delete()
        return count
