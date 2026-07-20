"""
Validation helpers for Outlook Graph Django settings.

Treats empty/whitespace and project placeholder values as not configured so
localhost and production follow the same EMAIL_NOT_CONFIGURED path.
"""

from __future__ import annotations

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
