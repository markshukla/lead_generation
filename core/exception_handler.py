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

from rest_framework.views import exception_handler
from rest_framework import status as http_status

logger = logging.getLogger(__name__)

ERROR_CODE_MAP = {
    http_status.HTTP_400_BAD_REQUEST:            "VALIDATION_ERROR",
    http_status.HTTP_401_UNAUTHORIZED:           "AUTHENTICATION_ERROR",
    http_status.HTTP_403_FORBIDDEN:              "PERMISSION_DENIED",
    http_status.HTTP_404_NOT_FOUND:              "NOT_FOUND",
    http_status.HTTP_405_METHOD_NOT_ALLOWED:     "METHOD_NOT_ALLOWED",
    http_status.HTTP_429_TOO_MANY_REQUESTS:      "THROTTLED",
    http_status.HTTP_500_INTERNAL_SERVER_ERROR:   "SERVER_ERROR",
}


def _flatten_detail(detail):
    """Convert DRF's nested error detail into a readable string or dict."""
    if isinstance(detail, list):
        messages = [str(item) for item in detail]
        return messages[0] if len(messages) == 1 else messages
    if isinstance(detail, dict):
        flat = {}
        for key, value in detail.items():
            if isinstance(value, list):
                flat[key] = [str(v) for v in value]
            else:
                flat[key] = str(value)
        return flat
    return str(detail)


def custom_exception_handler(exc, context):
    response = exception_handler(exc, context)

    if response is None:
        return response

    code = ERROR_CODE_MAP.get(response.status_code, "ERROR")
    detail = _flatten_detail(response.data.get("detail", response.data))

    response.data = {
        "success": False,
        "error": {
            "code": code,
            "message": detail,
        },
    }

    return response
