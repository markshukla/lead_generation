"""Unit tests for shared phone validation."""

from django.test import SimpleTestCase

from core.phone_validation import INVALID_PHONE_MESSAGE, validate_phone_optional


class PhoneValidationTests(SimpleTestCase):
    def test_blank_values_are_optional(self):
        self.assertIsNone(validate_phone_optional(None))
        self.assertIsNone(validate_phone_optional(""))
        self.assertIsNone(validate_phone_optional("   "))

    def test_accepts_common_international_formats(self):
        self.assertEqual(validate_phone_optional("+919876543210"), "+919876543210")
        self.assertEqual(validate_phone_optional("9876543210"), "+919876543210")
        self.assertEqual(validate_phone_optional("+1-202-555-0100"), "+12025550100")
        self.assertEqual(validate_phone_optional("+44 7700 900123"), "+447700900123")

    def test_rejects_invalid_values(self):
        for value in ("abc123", "123", "++++++", "phone"):
            with self.assertRaisesMessage(ValueError, INVALID_PHONE_MESSAGE):
                validate_phone_optional(value)

    def test_rejects_too_short_international_number(self):
        with self.assertRaisesMessage(ValueError, INVALID_PHONE_MESSAGE):
            validate_phone_optional("+1 555")
