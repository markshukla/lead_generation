"""
Shared phone validation using ``phonenumbers`` (India default region).
Used by leads (clients), candidates, and DRF serializers.
"""

from __future__ import annotations

import phonenumbers
from django.conf import settings


def default_phone_region() -> str:
    return getattr(settings, "PHONENUMBER_DEFAULT_REGION", "IN") or "IN"


def validate_phone_optional(value: str | None) -> str | None:
    """
    Optional phone: blank/None → None; otherwise parse with default region and
    return E.164 (e.g. +919876543210).
    """
    if value is None:
        return None
    raw = str(value).strip()
    if not raw:
        return None

    region = default_phone_region()
    try:
        parsed = phonenumbers.parse(raw, region)
    except phonenumbers.NumberParseException as exc:
        raise ValueError(
            f"Enter a valid phone number (default country: {region})."
        ) from exc

    if not phonenumbers.is_valid_number(parsed):
        raise ValueError(
            f"Enter a valid phone number (default country: {region})."
        )

    return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
