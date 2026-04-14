"""
Candidate write validation — single source of business rules for create/update.

Numeric limits are loaded from:
  apps/candidates/data/candidate_validation_constants.json
Mirror file (keep identical):
  frontend/src/modules/candidates/validation/candidate_validation_constants.json
"""

from __future__ import annotations

import json
import re
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from django.core.validators import EmailValidator, URLValidator

_CONSTANTS_PATH = Path(__file__).resolve().parent / "data" / "candidate_validation_constants.json"
with _CONSTANTS_PATH.open(encoding="utf-8") as _f:
    _C = json.load(_f)

PHONE_DIGITS_MIN: int = int(_C["phone_digits_min"])
PHONE_DIGITS_MAX: int = int(_C["phone_digits_max"])
FULL_NAME_MIN_LEN: int = int(_C["full_name_min_length"])
FULL_NAME_MAX_LEN: int = int(_C["full_name_max_length"])
NOTES_MAX_LEN: int = int(_C["notes_max_length"])
YEARS_EXP_MAX: int = int(_C["years_experience_max"])
PRIMARY_EMAIL_MAX_LEN: int = int(_C["primary_email_max_length"])

# Aligned with frontend candidateValidation.ts (RFC 5322–style practical subset)
EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$", re.IGNORECASE)

_EMAIL_VALIDATOR = EmailValidator()

_URL_VALIDATOR = URLValidator(schemes=("http", "https"))


def normalize_primary_email(value: str | None) -> str:
    return (value or "").strip().lower()


def validate_full_name(value: str | None) -> str:
    raw = (value or "").strip()
    if not raw:
        raise ValueError("Full name is required.")
    if len(raw) < FULL_NAME_MIN_LEN:
        raise ValueError("Please enter at least 2 characters.")
    if len(raw) > FULL_NAME_MAX_LEN:
        raise ValueError(f"Full name must be {FULL_NAME_MAX_LEN} characters or fewer.")
    return raw


def validate_primary_email_format(value: str | None) -> str:
    email = normalize_primary_email(value)
    if not email:
        raise ValueError("Email address is required.")
    if len(email) > PRIMARY_EMAIL_MAX_LEN:
        raise ValueError("Email address is too long.")
    if not EMAIL_PATTERN.match(email):
        raise ValueError("Enter a valid email address (e.g. name@example.com).")
    try:
        _EMAIL_VALIDATOR(email)
    except Exception:
        raise ValueError("Enter a valid email address (e.g. name@example.com).") from None
    return email


def _phone_digit_count(value: str | None) -> int:
    if value is None:
        return 0
    return len(re.sub(r"\D", "", str(value)))


def validate_phone_optional(value: str | None) -> str | None:
    if value is None:
        return None
    s = str(value).strip()
    if not s:
        return None
    n = _phone_digit_count(s)
    if n < PHONE_DIGITS_MIN or n > PHONE_DIGITS_MAX:
        raise ValueError(
            "Enter a phone number with "
            f"{PHONE_DIGITS_MIN}–{PHONE_DIGITS_MAX} digits (country code included), or leave blank."
        )
    return s


def normalize_optional_http_url(value: str | None) -> str | None:
    if value is None:
        return None
    s = str(value).strip()
    if not s:
        return None
    href = s if re.match(r"^https?://", s, re.IGNORECASE) else f"https://{s}"
    _URL_VALIDATOR(href)
    parsed = urlparse(href)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("Enter a valid URL (e.g. https://…), or leave blank.")
    return href


def validate_years_of_experience_optional(value: Any) -> Decimal | None:
    if value is None or value == "":
        return None
    try:
        d = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        raise ValueError("Enter a valid number between 0 and 80, or leave blank.") from None
    if d < 0 or d > YEARS_EXP_MAX:
        raise ValueError(
            f"Enter a valid number between 0 and {YEARS_EXP_MAX}, or leave blank."
        )
    return d


def validate_money_optional(value: Any, label: str) -> Decimal | None:
    if value is None or value == "":
        return None
    try:
        d = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        raise ValueError("Enter a valid amount (0 or greater), or leave blank.") from None
    if d < 0:
        raise ValueError(f"{label} cannot be negative.")
    return d


def validate_notes_optional(value: str | None) -> str:
    s = "" if value is None else str(value)
    if len(s) > NOTES_MAX_LEN:
        raise ValueError(f"Notes must be {NOTES_MAX_LEN:,} characters or fewer.")
    return s


def validate_secondary_emails_list(secondary: list[str] | None, primary: str) -> list[str]:
    if not secondary:
        return []
    cleaned: list[str] = []
    seen: set[str] = set()
    for item in secondary:
        e = normalize_primary_email(item)
        if not e:
            continue
        if e == primary:
            raise ValueError("Secondary emails cannot include the primary email.")
        if e in seen:
            continue
        seen.add(e)
        try:
            _EMAIL_VALIDATOR(e)
        except Exception:
            raise ValueError("One or more secondary emails are invalid. Remove or fix them.") from None
        if not EMAIL_PATTERN.match(e):
            raise ValueError("One or more secondary emails are invalid. Remove or fix them.")
        cleaned.append(e)
    return cleaned
