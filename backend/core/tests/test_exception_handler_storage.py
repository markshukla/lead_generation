"""Tests for StorageConfigurationError handling in the DRF exception handler."""

from django.core.exceptions import ValidationError as DjangoValidationError
from django.test import SimpleTestCase
from rest_framework import status

from core.exception_handler import custom_exception_handler
from core.phone_validation import INVALID_PHONE_MESSAGE
from core.storage_errors import StorageConfigurationError, STORAGE_CONFIGURATION_DEFAULT_MESSAGE


class StorageConfigurationExceptionHandlerTests(SimpleTestCase):
    def test_returns_503_envelope(self):
        exc = StorageConfigurationError()
        response = custom_exception_handler(exc, context={})
        self.assertIsNotNone(response)
        assert response is not None
        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertEqual(response.data["success"], False)
        self.assertEqual(response.data["error"]["code"], "S3_CONFIGURATION_ERROR")
        self.assertEqual(response.data["error"]["message"], STORAGE_CONFIGURATION_DEFAULT_MESSAGE)

    def test_keeps_legacy_error_code_for_compatibility(self):
        exc = StorageConfigurationError("Supabase credentials are invalid.")
        response = custom_exception_handler(exc, context={})
        assert response is not None
        self.assertEqual(response.data["error"]["code"], "S3_CONFIGURATION_ERROR")

    def test_uses_custom_message(self):
        exc = StorageConfigurationError("Custom storage failure.")
        response = custom_exception_handler(exc, context={})
        assert response is not None
        self.assertEqual(response.data["error"]["message"], "Custom storage failure.")


class DjangoValidationExceptionHandlerTests(SimpleTestCase):
    def test_model_phone_validation_becomes_400_envelope(self):
        exc = DjangoValidationError({"phone": [INVALID_PHONE_MESSAGE]})
        response = custom_exception_handler(exc, context={})
        self.assertIsNotNone(response)
        assert response is not None
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data["error"]["code"], "VALIDATION_ERROR")
        self.assertEqual(response.data["error"]["fields"]["phone"], INVALID_PHONE_MESSAGE)
        self.assertIn("phone", response.data["error"]["message"])
