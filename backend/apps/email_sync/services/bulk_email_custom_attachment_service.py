"""
Upload, validate, load, and cleanup custom bulk email attachments.
"""

from __future__ import annotations

import logging
import mimetypes
import os

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.authentication.helpers import safe_delete_file
from apps.authentication.models import User
from apps.email_sync.models import BulkEmailBatch, BulkEmailCustomAttachment
from apps.email_sync.services.bulk_email_logging import log_bulk_email_event
from apps.email_sync.services.bulk_email_upload_config import (
    BLOCKED_EXECUTABLE_EXTENSIONS,
    get_bulk_email_upload_config,
)
from apps.email_sync.services.email_sender import OutboundAttachment

logger = logging.getLogger(__name__)

PENDING_ORPHAN_HOURS = 24


class BulkEmailAttachmentLoadError(RuntimeError):
    """Raised when an expected attachment file cannot be read from storage."""


def _safe_filename(name: str) -> str:
    cleaned = os.path.basename((name or "attachment").replace("\\", "/")).strip()
    cleaned = cleaned.replace("\x00", "").replace("/", "").replace("\\", "")
    if cleaned in {"", ".", ".."}:
        raise ValidationError("Filename is invalid.")
    if ".." in cleaned:
        raise ValidationError("Filename is invalid.")
    return cleaned[:255]


def file_extension(filename: str) -> str:
    _, ext = os.path.splitext(filename or "")
    return ext.lower().lstrip(".")


def validate_extension(*, filename: str, allowed_extensions: list[str]) -> None:
    ext = file_extension(filename)
    if not ext:
        raise ValidationError("This file type is not allowed.")
    if ext in BLOCKED_EXECUTABLE_EXTENSIONS:
        raise ValidationError("This file type is not allowed.")
    if ext not in allowed_extensions:
        raise ValidationError("This file type is not allowed.")


def validate_file_size(*, size_bytes: int, max_file_size_bytes: int) -> None:
    if size_bytes <= 0:
        raise ValidationError("File is empty.")
    if size_bytes > max_file_size_bytes:
        max_mb = max_file_size_bytes // (1024 * 1024)
        raise ValidationError(f"Maximum file size is {max_mb} MB.")


def validate_total_size(*, sizes: list[int], max_total_size_bytes: int) -> None:
    total = sum(sizes)
    if total > max_total_size_bytes:
        max_mb = max_total_size_bytes // (1024 * 1024)
        raise ValidationError(f"Total attachment size cannot exceed {max_mb} MB.")


def validate_no_duplicate_filenames(*, filenames: list[str]) -> None:
    normalized = [name.strip().lower() for name in filenames if name.strip()]
    if len(normalized) != len(set(normalized)):
        raise ValidationError("Duplicate filenames are not allowed.")


def guess_content_type(filename: str) -> str:
    guessed, _ = mimetypes.guess_type(filename)
    return guessed or "application/octet-stream"


def cleanup_orphaned_uploads(*, user: User | None = None) -> int:
    cutoff = timezone.now() - timezone.timedelta(hours=PENDING_ORPHAN_HOURS)
    qs = BulkEmailCustomAttachment.objects.filter(batch_id__isnull=True, created_at__lt=cutoff)
    if user is not None:
        qs = qs.filter(uploaded_by=user)
    deleted = 0
    for row in qs.iterator():
        safe_delete_file(row.file)
        row.delete()
        deleted += 1
    return deleted


def cleanup_batch_custom_attachments(*, batch_id: int) -> int:
    qs = BulkEmailCustomAttachment.objects.filter(batch_id=batch_id)
    deleted = 0
    for row in qs.iterator():
        safe_delete_file(row.file)
        row.delete()
        deleted += 1
    return deleted


class BulkEmailCustomAttachmentService:
    @staticmethod
    def get_pending_attachments(*, user: User, attachment_ids: list[int]) -> list[BulkEmailCustomAttachment]:
        if not attachment_ids:
            return []
        rows = list(
            BulkEmailCustomAttachment.objects.filter(
                pk__in=attachment_ids,
                uploaded_by=user,
                batch_id__isnull=True,
            ).order_by("id")
        )
        if len(rows) != len(set(attachment_ids)):
            raise ValidationError("One or more custom attachments are invalid or already used.")
        return rows

    @staticmethod
    def serialize_attachment(row: BulkEmailCustomAttachment) -> dict[str, object]:
        return {
            "id": row.pk,
            "filename": row.original_filename,
            "size_bytes": row.size_bytes,
            "content_type": row.content_type,
            "uploaded_at": row.created_at.isoformat() if row.created_at else None,
        }

    @classmethod
    def upload(
        cls,
        *,
        user: User,
        uploaded_file,
        existing_filenames: list[str] | None = None,
        existing_total_bytes: int = 0,
    ) -> BulkEmailCustomAttachment:
        config = get_bulk_email_upload_config()
        max_file_bytes = int(config["max_file_size_bytes"])
        max_total_bytes = int(config["max_total_size_bytes"])
        allowed_extensions = list(config["allowed_extensions"])

        cleanup_orphaned_uploads(user=user)

        original_name = _safe_filename(getattr(uploaded_file, "name", "") or "attachment")
        validate_extension(filename=original_name, allowed_extensions=allowed_extensions)

        size_bytes = int(getattr(uploaded_file, "size", 0) or 0)
        validate_file_size(size_bytes=size_bytes, max_file_size_bytes=max_file_bytes)

        existing = list(existing_filenames or [])
        validate_no_duplicate_filenames(filenames=[*existing, original_name])
        validate_total_size(
            sizes=[existing_total_bytes, size_bytes],
            max_total_size_bytes=max_total_bytes,
        )

        content_type = (
            getattr(uploaded_file, "content_type", "") or guess_content_type(original_name)
        ).strip() or "application/octet-stream"

        row = BulkEmailCustomAttachment.objects.create(
            uploaded_by=user,
            file=uploaded_file,
            original_filename=original_name,
            content_type=content_type[:128],
            size_bytes=size_bytes,
        )
        log_bulk_email_event(
            logging.INFO,
            "custom_attachment_uploaded",
            attachment_id=row.pk,
            filename=original_name,
            size_bytes=size_bytes,
        )
        return row

    @classmethod
    def delete_upload(cls, *, attachment_id: int, user: User) -> None:
        row = (
            BulkEmailCustomAttachment.objects.filter(pk=attachment_id, uploaded_by=user, batch_id__isnull=True)
            .first()
        )
        if row is None:
            raise ValidationError("Attachment not found or already linked to a batch.")
        safe_delete_file(row.file)
        row.delete()
        log_bulk_email_event(
            logging.INFO,
            "custom_attachment_deleted",
            attachment_id=attachment_id,
        )

    @classmethod
    def link_attachments_to_batch(
        cls,
        *,
        user: User,
        batch: BulkEmailBatch,
        attachment_ids: list[int],
        attachment_types: list[str],
    ) -> list[BulkEmailCustomAttachment]:
        if not attachment_ids:
            return []

        config = get_bulk_email_upload_config()
        max_total_bytes = int(config["max_total_size_bytes"])
        allowed_extensions = list(config["allowed_extensions"])

        rows = cls.get_pending_attachments(user=user, attachment_ids=attachment_ids)

        filenames = [row.original_filename for row in rows]
        validate_no_duplicate_filenames(filenames=filenames)

        for row in rows:
            validate_extension(filename=row.original_filename, allowed_extensions=allowed_extensions)
            validate_file_size(size_bytes=row.size_bytes, max_file_size_bytes=int(config["max_file_size_bytes"]))

        custom_bytes = sum(row.size_bytes for row in rows)
        validate_total_size(sizes=[custom_bytes], max_total_size_bytes=max_total_bytes)

        with transaction.atomic():
            BulkEmailCustomAttachment.objects.filter(pk__in=[row.pk for row in rows]).update(batch=batch)
            return list(
                BulkEmailCustomAttachment.objects.filter(batch=batch).order_by("id")
            )

    @staticmethod
    def load_custom_attachments(*, batch: BulkEmailBatch) -> list[OutboundAttachment]:
        loaded: list[OutboundAttachment] = []
        for row in batch.custom_attachments.order_by("id"):
            try:
                with row.file.open("rb") as handle:
                    content = handle.read()
            except Exception as exc:
                logger.warning(
                    "Failed to read custom attachment id=%s batch_id=%s",
                    row.pk,
                    batch.pk,
                )
                raise BulkEmailAttachmentLoadError(
                    f"Unable to read custom attachment {row.original_filename or row.pk}."
                ) from exc
            if not content:
                raise BulkEmailAttachmentLoadError(
                    f"Custom attachment {row.original_filename or row.pk} is empty or unavailable."
                )
            loaded.append(
                OutboundAttachment(
                    name=row.original_filename,
                    content_bytes=content,
                    content_type=row.content_type or guess_content_type(row.original_filename),
                )
            )
        return loaded

    @staticmethod
    def list_batch_attachments(*, batch: BulkEmailBatch) -> list[dict[str, object]]:
        return [
            BulkEmailCustomAttachmentService.serialize_attachment(row)
            for row in batch.custom_attachments.order_by("id")
        ]
