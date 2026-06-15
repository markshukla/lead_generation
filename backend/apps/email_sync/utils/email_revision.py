"""Content hashing and revision snapshots for email sync (no silent overwrites)."""

from __future__ import annotations

import hashlib
import json
from copy import deepcopy
from datetime import datetime
from typing import Any

from django.utils import timezone

CONTENT_HASH_FIELDS = (
    "subject",
    "body_text",
    "sender",
    "recipient",
    "cc",
    "bcc",
    "sent_at",
    "internet_message_id",
)


def _normalize_hash_value(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.isoformat()
    return str(value)


def compute_content_hash(data: dict[str, Any]) -> str:
    """Stable hash over fields that define visible email content."""
    payload = {field: _normalize_hash_value(data.get(field)) for field in CONTENT_HASH_FIELDS}
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()[:32]


def _revision_snapshot(email_log: Any) -> dict[str, Any]:
    meta = deepcopy(email_log.metadata or {})
    meta.pop("revisions", None)
    return {
        "synced_at": timezone.now().isoformat(),
        "subject": email_log.subject or "",
        "body_text": email_log.body_text or "",
        "sender": email_log.sender or "",
        "recipient": email_log.recipient or "",
        "cc": email_log.cc or "",
        "bcc": email_log.bcc or "",
        "sent_at": _normalize_hash_value(email_log.sent_at),
        "internet_message_id": email_log.internet_message_id or "",
        "sync_version": email_log.sync_version or 0,
        "metadata": meta,
    }


def append_content_revision(
    metadata: dict[str, Any] | None,
    email_log: Any,
    *,
    max_revisions: int,
) -> dict[str, Any]:
    """Store prior content in ``metadata['revisions']`` before applying new values."""
    meta = dict(metadata or {})
    revisions: list[dict[str, Any]] = list(meta.get("revisions") or [])
    revisions.append(_revision_snapshot(email_log))
    if max_revisions > 0 and len(revisions) > max_revisions:
        revisions = revisions[-max_revisions:]
    meta["revisions"] = revisions
    return meta


def init_sync_metadata(row_data: dict[str, Any], *, synced_at: datetime | None = None) -> dict[str, Any]:
    """Attach content hash and empty revision list for newly synced rows."""
    meta = dict(row_data.get("metadata") or {})
    meta["content_hash"] = compute_content_hash(row_data)
    meta.setdefault("revisions", [])
    meta["last_synced_at"] = (synced_at or timezone.now()).isoformat()
    return meta
