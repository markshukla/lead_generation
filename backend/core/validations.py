"""
core/validations.py
===================
Shared validation utilities:
  - CustomValidationError  — project-wide API exception (400)
  - validate_non_negative  — reusable numeric field validator
"""

from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, _get_error_details


class CustomValidationError(APIException):
    """
    Custom exception for business-rule validation errors.
    Extends DRF's APIException with a 400 status code.
    """

    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = _("Invalid input.")
    default_code = "invalid"

    def __init__(self, detail=None, code=None):
        if detail is None:
            detail = self.default_detail
        if code is None:
            code = self.default_code
        self.detail = _get_error_details(detail, code)


def validate_non_negative(value, field_label: str = "This field"):
    """Reusable validator for numeric fields that must be >= 0."""
    if value is not None and value < 0:
        raise serializers.ValidationError(f"{field_label} cannot be negative.")
    return value