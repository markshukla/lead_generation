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
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from enum import Enum
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from django.core.validators import EmailValidator, URLValidator
from django.utils import timezone

_CONSTANTS_PATH = Path(__file__).resolve().parent / "data" / "candidate_validation_constants.json"
with _CONSTANTS_PATH.open(encoding="utf-8") as _f:
    _C = json.load(_f)

FULL_NAME_MIN_LEN: int = int(_C["full_name_min_length"])
FULL_NAME_MAX_LEN: int = int(_C["full_name_max_length"])
YEARS_EXP_MAX: int = int(_C["years_experience_max"])
PRIMARY_EMAIL_MAX_LEN: int = int(_C["primary_email_max_length"])

# Aligned with frontend candidateValidation.ts (RFC 5322–style practical subset)
EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$", re.IGNORECASE)

_EMAIL_VALIDATOR = EmailValidator()

INVALID_EMAIL_MESSAGE = "Enter a valid email address (e.g. name@example.com)."

_TLD_PATTERN = re.compile(r"^[a-zA-Z]{2,}$")


def _email_tld_is_valid(email: str) -> bool:
    """Final domain segment after the last dot must be letters only, at least 2 chars."""
    at_index = email.rfind("@")
    if at_index == -1:
        return False
    domain = email[at_index + 1 :]
    last_dot = domain.rfind(".")
    if last_dot == -1:
        return False
    tld = domain[last_dot + 1 :]
    return bool(_TLD_PATTERN.match(tld))


def _validate_email_format(email: str) -> None:
    if not EMAIL_PATTERN.match(email):
        raise ValueError(INVALID_EMAIL_MESSAGE)
    try:
        _EMAIL_VALIDATOR(email)
    except Exception:
        raise ValueError(INVALID_EMAIL_MESSAGE) from None
    if not _email_tld_is_valid(email):
        raise ValueError(INVALID_EMAIL_MESSAGE)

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
    _validate_email_format(email)
    return email


def validate_phone_optional(value: str | None) -> str | None:
    from core.phone_validation import validate_phone_optional as _validate

    return _validate(value)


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


EXPECTED_JOINING_PAST_MESSAGE = "Expected joining date cannot be earlier than today."


def parse_expected_joining_date(value: Any) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    raw = str(value).strip()
    if not raw:
        raise ValueError("Enter a valid date.")
    iso_candidate = raw[:10]
    try:
        return date.fromisoformat(iso_candidate)
    except ValueError:
        pass
    for fmt in ("%B %d, %Y", "%b %d, %Y"):
        try:
            return datetime.strptime(raw, fmt).date()
        except ValueError:
            continue
    if re.fullmatch(r"\d{1,2}/\d{1,2}/\d{4}", raw):
        day_str, month_str, year_str = raw.split("/")
        try:
            return date(int(year_str), int(month_str), int(day_str))
        except ValueError as exc:
            raise ValueError("Enter a valid date.") from exc
    raise ValueError("Enter a valid date.")


def validate_expected_joining_optional(value: Any) -> date | None:
    """
    Authoritative expected_joining rule for create/update and delegated bulk-email checks.

    Allowed: None/empty, today, future dates.
    Blocked: past dates (compared to timezone.localdate()).
    """
    if value is None or value == "":
        return None
    parsed = parse_expected_joining_date(value)
    if parsed < timezone.localdate():
        raise ValueError(EXPECTED_JOINING_PAST_MESSAGE)
    return parsed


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


def validate_bulk_import_state_optional(
    value: str | None,
    *,
    enum_class: type[Enum],
    default: str,
) -> str:
    if value in (None, ""):
        return default
    allowed = {member.value for member in enum_class.__members__.values()}
    if value not in allowed:
        raise ValueError(f"Must be one of: {sorted(allowed)}")
    return value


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
            _validate_email_format(e)
        except ValueError:
            raise ValueError("One or more secondary emails are invalid. Remove or fix them.") from None
        cleaned.append(e)
    return cleaned
