"""
Shared phone validation using ``phonenumbers`` (India default region).
Used by leads (clients), candidates, bench pool, and DRF serializers.
"""

from __future__ import annotations

import phonenumbers
from django.conf import settings

INVALID_PHONE_MESSAGE = (
    "The phone number must be a valid national or international phone number."
)

_MIN_PHONE_DIGITS = 7


def default_phone_region() -> str:
    return getattr(settings, "PHONENUMBER_DEFAULT_REGION", "IN") or "IN"


def _digit_count(value: str) -> int:
    return sum(char.isdigit() for char in value)


def validate_phone_optional(value: str | None) -> str | None:
    """
    Optional phone: blank/None → None; otherwise parse with default region and
    return E.164 (e.g. +919876543210).

    Accepts common national and international formats. Rejects alphabetic garbage
    and numbers that are too short to be plausible.
    """
    if value is None:
        return None
    raw = str(value).strip()
    if not raw:
        return None

    if any(char.isalpha() for char in raw):
        raise ValueError(INVALID_PHONE_MESSAGE)

    digits = _digit_count(raw)
    if digits < _MIN_PHONE_DIGITS:
        raise ValueError(INVALID_PHONE_MESSAGE)

    region = None if raw.startswith("+") else default_phone_region()
    try:
        parsed = phonenumbers.parse(raw, region)
    except phonenumbers.NumberParseException as exc:
        raise ValueError(INVALID_PHONE_MESSAGE) from exc

    if phonenumbers.is_valid_number(parsed):
        return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)

    if phonenumbers.is_possible_number(parsed) and digits >= 10:
        return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)

    raise ValueError(INVALID_PHONE_MESSAGE)
