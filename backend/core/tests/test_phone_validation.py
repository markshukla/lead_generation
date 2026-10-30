"""Unit tests for shared phone validation."""

from django.test import SimpleTestCase
from rest_framework import serializers

from core.phone_validation import INVALID_PHONE_MESSAGE, validate_phone_optional
from core.serializers import OptionalPhoneField


class _PhoneSerializer(serializers.Serializer):
    phone = OptionalPhoneField()


class PhoneValidationTests(SimpleTestCase):
    def test_blank_values_are_optional(self):
        self.assertIsNone(validate_phone_optional(None))
        self.assertIsNone(validate_phone_optional(""))
        self.assertIsNone(validate_phone_optional("   "))

    def test_accepts_common_international_formats(self):
        self.assertEqual(validate_phone_optional("+911234567890"), "+911234567890")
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


class OptionalPhoneFieldTests(SimpleTestCase):
    def test_accepts_example_india_number_that_phonenumber_field_rejects(self):
        serializer = _PhoneSerializer(data={"phone": "+911234567890"})
        self.assertTrue(serializer.is_valid(), serializer.errors)
        self.assertEqual(serializer.validated_data["phone"], "+911234567890")

    def test_accepts_national_india_number(self):
        serializer = _PhoneSerializer(data={"phone": "9876543210"})
        self.assertTrue(serializer.is_valid(), serializer.errors)
        self.assertEqual(serializer.validated_data["phone"], "+919876543210")

    def test_blank_becomes_none(self):
        serializer = _PhoneSerializer(data={"phone": ""})
        self.assertTrue(serializer.is_valid(), serializer.errors)
        self.assertIsNone(serializer.validated_data["phone"])

    def test_rejects_incomplete_country_code(self):
        serializer = _PhoneSerializer(data={"phone": "+91"})
        self.assertFalse(serializer.is_valid())
        self.assertEqual(str(serializer.errors["phone"][0]), INVALID_PHONE_MESSAGE)
