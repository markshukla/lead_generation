"""
Validation helpers for Outlook Graph Django settings.

Treats empty/whitespace and project placeholder values as not configured so
localhost and production follow the same EMAIL_NOT_CONFIGURED path.
"""

from __future__ import annotations

import re

# Normalized tokens that indicate an unset deploy template value.
_PLACEHOLDER_LITERALS: frozenset[str] = frozenset(
    {
        "change-me",
        "change_me",
        "changeme",
        "change-me-to-a-long-random-string",
        "change-me-to-a-fernet-key",
        "none",
        "null",
        "undefined",
        "todo",
        "tbd",
    }
)

_PLACEHOLDER_PREFIXES: tuple[str, ...] = ("change-me", "change_me")
_PLACEHOLDER_MAILBOX_SUFFIXES: tuple[str, ...] = ("@yourcompany.com",)

# Azure portal shows Secret ID (UUID) separately from Secret Value; only the value works for MSAL.
_AZURE_CLIENT_SECRET_ID_PATTERN = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
    re.IGNORECASE,
)


def is_azure_client_secret_id_not_value(value: object | None) -> bool:
    """True when the value looks like an Azure secret ID (UUID), not the secret value."""
    normalized = normalize_outlook_graph_setting_value(value)
    if not normalized:
        return False
    return bool(_AZURE_CLIENT_SECRET_ID_PATTERN.match(normalized))


def normalize_outlook_graph_setting_value(value: object | None) -> str:
    if value is None:
        return ""
    return str(value).strip()


def is_outlook_graph_placeholder_value(value: object | None) -> bool:
    normalized = normalize_outlook_graph_setting_value(value)
    if not normalized:
        return True

    lowered = normalized.lower()
    if lowered in _PLACEHOLDER_LITERALS:
        return True

    for prefix in _PLACEHOLDER_PREFIXES:
        if lowered == prefix or lowered.startswith(f"{prefix}@"):
            return True
        if lowered.startswith(f"{prefix}-") or lowered.startswith(f"{prefix}_"):
            return True

    if any(lowered.endswith(suffix) for suffix in _PLACEHOLDER_MAILBOX_SUFFIXES):
        if "change" in lowered or lowered.endswith("@yourcompany.com"):
            return True

    return False
