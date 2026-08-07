"""
Shared OpenAPI schema fragments for drf-spectacular ``api_descriptions`` modules.

Centralizes repeated content-type keys, property builders, and multipart bodies
so Sonar duplicate-literal (python:S1192) issues stay resolved in one place.
"""

from __future__ import annotations

from typing import Any

MULTIPART_FORM_DATA = "multipart/form-data"

TYPE_OBJECT = "object"
TYPE_STRING = "string"
TYPE_INTEGER = "integer"
TYPE_ARRAY = "array"

FORMAT_BINARY = "binary"
FORMAT_EMAIL = "email"
FORMAT_PASSWORD = "password"
FORMAT_URI = "uri"

PHONE_OPTIONAL_DESC = "Phone number (optional)."
RESUME_PARSE_SCORE_DESC = "Resume file to parse and score."


def openapi_string_property(description: str, *, fmt: str | None = None, **extra: Any) -> dict[str, Any]:
    """Build a reusable OpenAPI string property definition."""
    prop: dict[str, Any] = {"type": TYPE_STRING, "description": description}
    if fmt:
        prop["format"] = fmt
    prop.update(extra)
    return prop


def openapi_binary_property(description: str) -> dict[str, Any]:
    """Build a reusable OpenAPI binary (file upload) property definition."""
    return openapi_string_property(description, fmt=FORMAT_BINARY)


def openapi_multipart_request(*, properties: dict[str, Any], required: list[str]) -> dict[str, Any]:
    """Wrap property definitions in a multipart/form-data request body schema."""
    return {
        MULTIPART_FORM_DATA: {
            "type": TYPE_OBJECT,
            "properties": properties,
            "required": required,
        }
    }


def openapi_error_400_schema(*, description: str = "Bad request") -> dict[str, Any]:
    """Standard 400 error response schema for manual extend_schema blocks."""
    return {
        "description": description,
        "schema": {
            "type": TYPE_OBJECT,
            "properties": {"error": openapi_string_property("Error message")},
        },
    }
