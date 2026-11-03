"""
Custom DRF Exception Handler
=============================
Wraps all error responses in the standard envelope:

    {
        "success": false,
        "error": {
            "code": "VALIDATION_ERROR",
            "message": "..."
        }
    }

Register in settings:
    REST_FRAMEWORK["EXCEPTION_HANDLER"] = "core.exception_handler.custom_exception_handler"
"""

import logging

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler
from rest_framework import status as http_status

from core.django_validation import django_validation_error_message
from core.storage_errors import StorageConfigurationError

try:
    from apps.companies.messages import PERMISSION_DENIED_USER_MESSAGE
except ImportError:  # pragma: no cover — app load order in minimal tests
    PERMISSION_DENIED_USER_MESSAGE = "You don't have permission to perform this action."

logger = logging.getLogger(__name__)

ERROR_CODE_MAP = {
    http_status.HTTP_400_BAD_REQUEST:            "VALIDATION_ERROR",
    http_status.HTTP_401_UNAUTHORIZED:           "AUTHENTICATION_ERROR",
    http_status.HTTP_403_FORBIDDEN:              "PERMISSION_DENIED",
    http_status.HTTP_404_NOT_FOUND:              "NOT_FOUND",
    http_status.HTTP_405_METHOD_NOT_ALLOWED:     "METHOD_NOT_ALLOWED",
    http_status.HTTP_429_TOO_MANY_REQUESTS:      "THROTTLED",
    http_status.HTTP_503_SERVICE_UNAVAILABLE:    "S3_CONFIGURATION_ERROR",
    http_status.HTTP_500_INTERNAL_SERVER_ERROR:   "SERVER_ERROR",
}


def _first_message(value) -> str:
    """Normalize DRF ErrorDetail / list / nested structures to one user-facing string."""
    if value is None:
        return ""
    if isinstance(value, list):
        if not value:
            return ""
        return _first_message(value[0])
    if isinstance(value, dict):
        if not value:
            return ""
        return _first_message(next(iter(value.values())))
    return str(value)


def _collect_field_errors(data: dict) -> dict[str, str]:
    """
    Build a flat { api_field_name: message } map for validation responses.
    Frontend maps these keys directly onto form fields.
    """
    out: dict[str, str] = {}
    for key, val in data.items():
        if key == "detail":
            continue
        msg = _first_message(val)
        if not msg:
            continue
        if key == "non_field_errors":
            out["general"] = msg
        else:
            out[key] = msg
    return out


def _validation_summary(fields: dict[str, str], fallback: str) -> str:
    if not fields:
        return fallback
    if len(fields) == 1:
        key, msg = next(iter(fields.items()))
        if key == "general":
            return msg
        label = key.replace("_", " ").strip() or key
        return f"{label}: {msg}" if msg else fallback
    return "Please fix the highlighted fields."


def custom_exception_handler(exc, context):
    if isinstance(exc, DjangoValidationError):
        payload = django_validation_error_message(exc)
        if isinstance(payload, dict):
            fields_flat = {key: _first_message(val) for key, val in payload.items()}
            summary = _validation_summary(fields_flat, "Validation failed.")
        else:
            fields_flat = {}
            summary = str(payload) if payload else "Validation failed."
        return Response(
            {
                "success": False,
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": summary,
                    "fields": fields_flat,
                },
            },
            status=http_status.HTTP_400_BAD_REQUEST,
        )

    if isinstance(exc, StorageConfigurationError):
        message = str(exc) or "File storage is unavailable."
        return Response(
            {
                "success": False,
                "error": {
                    "code": "S3_CONFIGURATION_ERROR",
                    "message": message,
                },
            },
            status=http_status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    response = exception_handler(exc, context)

    if response is None:
        return response

    code = ERROR_CODE_MAP.get(response.status_code, "ERROR")
    raw = response.data
    fields_flat: dict[str, str] = {}

    if isinstance(raw, dict):
        if "detail" in raw and len(raw) == 1:
            detail_only = _first_message(raw["detail"])
            if response.status_code == http_status.HTTP_403_FORBIDDEN and code == "PERMISSION_DENIED":
                detail_only = PERMISSION_DENIED_USER_MESSAGE
            payload = {
                "success": False,
                "error": {
                    "code": code,
                    "message": detail_only or "Request could not be processed.",
                    "fields": {},
                },
            }
            response.data = payload
            return response

        fields_flat = _collect_field_errors(raw)
        summary = _validation_summary(
            fields_flat,
            _first_message(raw.get("detail")) or "Validation failed.",
        )
    else:
        summary = str(raw)

    response.data = {
        "success": False,
        "error": {
            "code": code,
            "message": summary,
            "fields": fields_flat,
        },
    }

    return response
