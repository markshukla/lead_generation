"""Outlook sync configuration — single source of truth from Django settings / .env."""

from __future__ import annotations

import re

from django.conf import settings

OUTLOOK_SYNC_MODES = frozenset({"incremental", "full"})

# Microsoft Graph well-known mail folder names (case-insensitive input).
WELL_KNOWN_OUTLOOK_FOLDERS = {
    "inbox": "Inbox",
    "drafts": "Drafts",
    "sentitems": "SentItems",
    "deleteditems": "DeletedItems",
    "junkemail": "JunkEmail",
    "archive": "Archive",
    "outbox": "Outbox",
    "clutter": "Clutter",
    "conflicts": "Conflicts",
    "conversationhistory": "ConversationHistory",
}

OUTLOOK_FOLDER_GUID_RE = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)


def get_outlook_sync_mode() -> tuple[str | None, str | None]:
    """
    Read sync mode from OUTLOOK_SYNC_MODE (.env / settings only).

    Returns (mode, error_message).
    """
    mode = str(getattr(settings, "OUTLOOK_SYNC_MODE", "incremental")).strip().lower()
    if mode not in OUTLOOK_SYNC_MODES:
        allowed = ", ".join(sorted(OUTLOOK_SYNC_MODES))
        return None, f"OUTLOOK_SYNC_MODE must be one of: {allowed}."
    return mode, None


def get_outlook_max_pages_per_sync() -> int:
    """Read page cap from OUTLOOK_MAX_PAGES_PER_SYNC (.env / settings only)."""
    return int(getattr(settings, "OUTLOOK_MAX_PAGES_PER_SYNC", 2))


def get_outlook_auto_paginate() -> bool:
    """Whether one sync request should loop until delta coverage is complete."""
    return bool(getattr(settings, "OUTLOOK_SYNC_AUTO_PAGINATE", True))


def get_outlook_max_rounds_per_request() -> int:
    """Safety cap on pagination rounds per sync API call."""
    return int(getattr(settings, "OUTLOOK_SYNC_MAX_ROUNDS_PER_REQUEST", 50))


def normalize_outlook_folder(folder: str | None, *, default_folder: str) -> tuple[str | None, str | None]:
    """
    Normalize a folder name from settings defaults.

    Accepts well-known names or a Graph folder GUID.
    """
    if folder is None or not str(folder).strip():
        return default_folder.strip(), None

    value = str(folder).strip()
    if OUTLOOK_FOLDER_GUID_RE.match(value):
        return value, None

    canonical = WELL_KNOWN_OUTLOOK_FOLDERS.get(value.lower().replace(" ", ""))
    if canonical:
        return canonical, None

    if value in WELL_KNOWN_OUTLOOK_FOLDERS.values():
        return value, None

    return None, (
        f"Invalid Outlook folder {value!r}. "
        "Use a well-known folder (e.g. Inbox, SentItems) or a Graph folder ID."
    )
