"""
Storage key encoding and basename sanitization for Supabase/S3 uploads.

``encode_object_key_for_api`` percent-encodes each path segment for Supabase
HTTP API calls while preserving logical/DB keys unchanged.

``sanitize_storage_basename`` produces deterministic, collision-safe ASCII
basenames for **new** uploads only. Existing DB references are never rewritten.
"""

from __future__ import annotations

import hashlib
import os
import re
import unicodedata
from urllib.parse import quote, unquote

_ASCII_SAFE_BASENAME = re.compile(r"^[A-Za-z0-9._\- ]+$")


def encode_object_key_for_api(object_key: str) -> str:
    """
    Percent-encode each path segment for Supabase Storage HTTP requests.

    Slashes are preserved as path separators. Logical keys stored in the DB
    remain unencoded; this is applied only at the API boundary.
    """
    raw = str(object_key or "").strip().lstrip("/")
    if not raw:
        return ""
    segments = raw.split("/")
    return "/".join(quote(unquote(segment), safe="") for segment in segments)


def sanitize_storage_basename(filename: str) -> tuple[str, bool]:
    """
    Return ``(basename, was_sanitized)`` for a storage leaf filename.

    ASCII-safe names (``[A-Za-z0-9._- ]``) pass through unchanged after NFKC
    normalization. Non-ASCII or special characters produce a deterministic
    collision-safe name: ``{ascii_stem}_{sha8}{ext}`` where ``sha8`` is the
    first 8 hex chars of SHA-256 of the original basename.
    """
    basename = os.path.basename(str(filename or "file").replace("\\", "/"))
    if not basename:
        basename = "file"

    normalized = unicodedata.normalize("NFKC", basename)
    if _ASCII_SAFE_BASENAME.match(normalized):
        return normalized, normalized != basename

    stem, ext = os.path.splitext(normalized)
    digest = hashlib.sha256(basename.encode("utf-8")).hexdigest()[:8]
    ascii_stem = "".join(
        ch if ch.isascii() and (ch.isalnum() or ch in "._-") else "_"
        for ch in stem
    ).strip("._-") or "file"
    safe_name = f"{ascii_stem}_{digest}{ext.lower() if ext else ''}"
    return safe_name, True
