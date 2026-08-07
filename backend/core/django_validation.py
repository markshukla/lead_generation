"""
Helpers for Django ``ValidationError`` payloads in API responses.
"""

from __future__ import annotations

from django.core.exceptions import ValidationError


def django_validation_error_message(exc: ValidationError) -> str | dict:
    """Return a message or field map suitable for JSON error responses."""
    if getattr(exc, "message_dict", None):
        return exc.message_dict
    if getattr(exc, "messages", None):
        return exc.messages[0]
    return str(exc)
