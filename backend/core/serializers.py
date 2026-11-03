"""
core/serializers.py
===================
Shared, reusable serializers used across multiple apps.
"""

from __future__ import annotations

import json

from django.contrib.auth import get_user_model
from rest_framework import serializers
from rest_framework.fields import empty

from core.phone_validation import validate_phone_optional
from core.s3_helper import build_private_file_url

User = get_user_model()

INVALID_JSON_OBJECT_MESSAGE = "Enter valid JSON."
OPTIONAL_PHONE_HELP_TEXT = (
    "Optional national or international phone number. Example: +911234567890"
)


class OptionalPhoneField(serializers.CharField):
    """Optional phone write field; stores E.164 via validate_phone_optional."""

    def __init__(self, **kwargs):
        kwargs.setdefault("required", False)
        kwargs.setdefault("allow_null", True)
        kwargs.setdefault("allow_blank", True)
        kwargs.setdefault("help_text", OPTIONAL_PHONE_HELP_TEXT)
        super().__init__(**kwargs)

    def run_validation(self, data=empty):
        if data is not empty and data is not None and not str(data).strip():
            return None
        return super().run_validation(data)

    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        try:
            return validate_phone_optional(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc


class LenientJSONObjectField(serializers.Field):
    """
    Optional JSON object for API and multipart/form-data writes.

    Accepts omitted/blank values as ``{}``, parses JSON strings from multipart,
    and accepts native dict payloads from JSON requests.
    """

    default_error_messages = {
        "invalid_json": INVALID_JSON_OBJECT_MESSAGE,
        "invalid_type": "Must be a JSON object.",
    }

    def __init__(self, *args, **kwargs):
        kwargs.setdefault("required", False)
        kwargs.setdefault("allow_null", True)
        kwargs.setdefault("default", dict)
        super().__init__(*args, **kwargs)

    def get_value(self, dictionary):
        if self.field_name in dictionary:
            value = dictionary.get(self.field_name)
            if value in (None, ""):
                return {}
        return super().get_value(dictionary)

    def to_internal_value(self, data):
        if data in (None, "", {}, empty):
            return {}

        if isinstance(data, str):
            stripped = data.strip()
            if not stripped or stripped == "{}":
                return {}
            try:
                data = json.loads(stripped)
            except json.JSONDecodeError as exc:
                raise serializers.ValidationError(
                    self.error_messages["invalid_json"],
                    code="invalid",
                ) from exc

        if not isinstance(data, dict):
            raise serializers.ValidationError(
                self.error_messages["invalid_type"],
                code="invalid",
            )
        return data

    def to_representation(self, value):
        if value in (None, ""):
            return {}
        return value


class LenientListField(serializers.ListField):
    """
    Optional list field for multipart/form-data.

    Swagger and HTML forms often send empty array fields as ``""`` or ``['']``,
    which DRF would reject as blank list items. Treat those as an empty list.
    """

    def __init__(self, *args, **kwargs):
        kwargs.setdefault("required", False)
        kwargs.setdefault("allow_empty", True)
        super().__init__(*args, **kwargs)

    def get_value(self, dictionary):
        if hasattr(dictionary, "getlist") and self.field_name in dictionary:
            values = dictionary.getlist(self.field_name)
            if not values or all(value in (None, "") for value in values):
                return []
        elif self.field_name in dictionary:
            value = dictionary.get(self.field_name)
            if value in (None, ""):
                return []
        return super().get_value(dictionary)

    def to_internal_value(self, data):
        if data in (None, ""):
            return []
        if isinstance(data, str) and not data.strip():
            return []
        value = super().to_internal_value(data)
        if isinstance(value, list):
            return [item for item in value if item not in (None, "")]
        return value


class LenientUploadedFileField(serializers.FileField):
    """
    Prefer the real uploaded file when multipart input contains both a text
    placeholder and a file value for the same key.

    Some clients send existing file URLs/paths alongside the new upload.
    DRF treats multipart as HTML input and can pick the string value first,
    which then raises "The submitted data was not a file". For optional file
    fields we safely ignore stray strings and only validate actual uploads.
    """

    def get_value(self, dictionary):
        if hasattr(dictionary, "getlist") and self.field_name in dictionary:
            values = dictionary.getlist(self.field_name)
            for item in reversed(values):
                if hasattr(item, "name") and hasattr(item, "size"):
                    return item
            return empty
        return super().get_value(dictionary)


class UserMiniSerializer(serializers.ModelSerializer):
    """Minimal user representation — safe for API responses across all apps."""

    class Meta:
        model = User
        fields = ("id", "first_name", "last_name", "email")


class PrivateFileUrlSerializerMixin:
    """Shared resume / offer_letter URL builders for private storage fields."""

    def get_resume(self, obj):
        if not getattr(obj, "resume", None):
            return None
        if self.context.get("skip_private_file_presign"):
            return None
        return build_private_file_url(obj.resume, request=self.context.get("request"))

    def get_offer_letter(self, obj):
        if not getattr(obj, "offer_letter", None):
            return None
        if self.context.get("skip_private_file_presign"):
            return None
        return build_private_file_url(obj.offer_letter, request=self.context.get("request"))
