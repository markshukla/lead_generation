"""
Normalize and validate CC/BCC address lists for bulk email batches.
"""

from __future__ import annotations

from django.conf import settings
from django.core.exceptions import ValidationError

from apps.email_sync.utils.email_identity import normalize_email


def get_max_cc_recipients() -> int:
    return int(getattr(settings, "EMAIL_MAX_CC_RECIPIENTS", 20))


def get_max_bcc_recipients() -> int:
    return int(getattr(settings, "EMAIL_MAX_BCC_RECIPIENTS", 20))


def normalize_bulk_email_address_list(
    raw: list[str] | None,
    *,
    field_name: str,
    max_count: int,
) -> list[str]:
    if not raw:
        return []

    normalized: list[str] = []
    seen: set[str] = set()

    for item in raw:
        text = (item or "").strip()
        if not text:
            continue
        norm = normalize_email(text)
        if not norm:
            raise ValidationError({field_name: f"Invalid email address: {text}"})
        if norm in seen:
            continue
        seen.add(norm)
        normalized.append(norm)

    if len(normalized) > max_count:
        label = field_name.replace("_", " ")
        raise ValidationError({field_name: f"Maximum {max_count} {label} allowed."})

    return normalized
