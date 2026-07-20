"""
Bulk email custom attachment upload configuration (from Django settings / .env).
"""

from __future__ import annotations

from django.conf import settings

DEFAULT_ALLOWED_EXTENSIONS = (
    "pdf",
    "doc",
    "docx",
    "xls",
    "xlsx",
    "csv",
    "ppt",
    "pptx",
    "txt",
    "jpg",
    "jpeg",
    "png",
    "zip",
)

BLOCKED_EXECUTABLE_EXTENSIONS = frozenset(
    {
        "exe",
        "bat",
        "cmd",
        "com",
        "msi",
        "scr",
        "vbs",
        "js",
        "jar",
        "sh",
        "app",
        "deb",
        "rpm",
        "dmg",
        "apk",
        "dll",
        "so",
        "dylib",
        "ps1",
        "hta",
        "lnk",
        "reg",
        "inf",
        "cpl",
        "msc",
        "wsf",
        "wsh",
    }
)


def _normalize_extensions(values: list[str] | tuple[str, ...]) -> list[str]:
    normalized: list[str] = []
    seen: set[str] = set()
    for raw in values:
        ext = (raw or "").strip().lower().lstrip(".")
        if not ext or ext in seen or ext in BLOCKED_EXECUTABLE_EXTENSIONS:
            continue
        seen.add(ext)
        normalized.append(ext)
    return normalized


def get_bulk_email_upload_config() -> dict[str, object]:
    max_file_mb = int(getattr(settings, "EMAIL_ATTACHMENT_MAX_FILE_SIZE_MB", 10))
    max_total_mb = int(getattr(settings, "EMAIL_ATTACHMENT_MAX_TOTAL_SIZE_MB", 25))
    raw_extensions = getattr(settings, "EMAIL_ATTACHMENT_ALLOWED_EXTENSIONS", DEFAULT_ALLOWED_EXTENSIONS)
    allowed_extensions = _normalize_extensions(list(raw_extensions))
    if not allowed_extensions:
        allowed_extensions = list(DEFAULT_ALLOWED_EXTENSIONS)
    return {
        "max_file_size_mb": max_file_mb,
        "max_total_size_mb": max_total_mb,
        "max_file_size_bytes": max_file_mb * 1024 * 1024,
        "max_total_size_bytes": max_total_mb * 1024 * 1024,
        "allowed_extensions": allowed_extensions,
    }
