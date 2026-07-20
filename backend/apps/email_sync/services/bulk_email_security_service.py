"""
Input sanitization for bulk email headers and recipient addresses.
"""

from __future__ import annotations

import re

_HEADER_INJECTION_PATTERN = re.compile(r"[\r\n]+")
_CONTROL_CHAR_PATTERN = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")

MAX_EMAIL_SUBJECT_LENGTH = 255


def contains_header_injection(value: str) -> bool:
    text = value or ""
    return bool(_HEADER_INJECTION_PATTERN.search(text) or _CONTROL_CHAR_PATTERN.search(text))


def sanitize_email_subject(subject: str) -> str:
    """Remove header-injection characters and enforce subject length."""
    cleaned = _HEADER_INJECTION_PATTERN.sub(" ", subject or "")
    cleaned = _CONTROL_CHAR_PATTERN.sub("", cleaned)
    return cleaned.strip()[:MAX_EMAIL_SUBJECT_LENGTH]


def sanitize_recipient_address(address: str) -> str:
    """
    Normalize a single recipient address for outbound headers.

    Raises ValueError when the address contains header injection characters.
    """
    cleaned = (address or "").strip()
    if contains_header_injection(cleaned):
        raise ValueError("Recipient address contains invalid header characters.")
    cleaned = _CONTROL_CHAR_PATTERN.sub("", cleaned)
    if not cleaned:
        raise ValueError("Recipient address is empty.")
    return cleaned
