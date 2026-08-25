"""Shared storage key builders for S3, Supabase, and Django FileField uploads."""

from __future__ import annotations

import os
import uuid
from datetime import datetime

from django.utils import timezone

from core.storage_key_utils import sanitize_storage_basename


def build_dated_storage_path(
    folder_prefix: str,
    filename: str,
    *,
    now: datetime | None = None,
    middle_segment: str | None = None,
) -> str:
    """
    Build a dated object key: ``{folder}/{YYYY}/{MM}/{DD}/{uuid8}_{basename}``.

    When ``middle_segment`` is set (e.g. an email message id), the path becomes
    ``{folder}/{YYYY}/{MM}/{DD}/{middle}/{uuid8}_{basename}``.
    """
    prefix = str(folder_prefix or "").strip().strip("/")
    raw_basename = os.path.basename(str(filename or "file").replace("\\", "/"))
    basename, _ = sanitize_storage_basename(raw_basename or "file")
    unique_id = str(uuid.uuid4())[:8]
    ts = now or timezone.now()
    dated_prefix = f"{ts.year}/{ts.month:02d}/{ts.day:02d}"
    middle = str(middle_segment or "").strip().strip("/")
    leaf = f"{unique_id}_{basename}"
    parts = [prefix, dated_prefix]
    if middle:
        parts.append(middle)
    parts.append(leaf)
    return "/".join(part for part in parts if part)
