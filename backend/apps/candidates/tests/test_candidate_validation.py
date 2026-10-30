"""Unit tests for `candidate_validation` (no DB) and phone write serializer."""

from datetime import timedelta
from decimal import Decimal

from django.test import SimpleTestCase, TestCase

from apps.candidates import candidate_validation as cv
from apps.candidates.serializers.candidate_serializers import CandidateCreateUpdateSerializer
from core.phone_validation import INVALID_PHONE_MESSAGE


class CandidateValidationTests(SimpleTestCase):
    def test_validate_full_name_required(self):
        with self.assertRaisesMessage(ValueError, "Full name is required."):
            cv.validate_full_name("")
        with self.assertRaisesMessage(ValueError, "Please enter at least 2 characters."):
            cv.validate_full_name("A")

    def test_validate_full_name_ok(self):
        self.assertEqual(cv.validate_full_name("  Jane Doe  "), "Jane Doe")

    def test_validate_primary_email_format(self):
        with self.assertRaises(ValueError):
            cv.validate_primary_email_format("not-an-email")
        self.assertEqual(
            cv.validate_primary_email_format("Test@Example.COM"),
            "test@example.com",
        )

    def test_validate_primary_email_format_tld_rule(self):
        valid_emails = [
            "name@example.com",
            "name@example.co.uk",
            "user@mail.company.co.uk",
            "ram@gmail.com",
        ]
        invalid_emails = [
            "name@example.co0m",
            "name@example.123",
            "name@example.c",
            "ram@gmail.co0m",
        ]
        for email in valid_emails:
            with self.subTest(email=email):
                self.assertEqual(cv.validate_primary_email_format(email), email.lower())
        for email in invalid_emails:
            with self.subTest(email=email):
                with self.assertRaisesMessage(ValueError, cv.INVALID_EMAIL_MESSAGE):
                    cv.validate_primary_email_format(email)

    def test_validate_secondary_emails_list_rejects_invalid_tld(self):
        with self.assertRaisesMessage(
            ValueError,
            "One or more secondary emails are invalid. Remove or fix them.",
        ):
            cv.validate_secondary_emails_list(["alt@example.co0m"], "primary@example.com")

    def test_validate_phone_optional(self):
        self.assertIsNone(cv.validate_phone_optional(None))
        self.assertIsNone(cv.validate_phone_optional("  "))
        with self.assertRaises(ValueError):
            cv.validate_phone_optional("+1 555")
        self.assertEqual(cv.validate_phone_optional("9876543210"), "+919876543210")
        self.assertEqual(cv.validate_phone_optional("+44 7700 900123"), "+447700900123")

    def test_validate_secondary_emails_list(self):
        primary = "a@b.com"
        out = cv.validate_secondary_emails_list(["x@y.com", "X@Y.COM", "  "], primary)
        self.assertEqual(out, ["x@y.com"])
        with self.assertRaises(ValueError):
            cv.validate_secondary_emails_list(["a@b.com"], primary)

    def test_validate_money_optional_negative(self):
        with self.assertRaises(ValueError):
            cv.validate_money_optional(-1, "Expected CTC")

    def test_validate_years_of_experience_optional(self):
        self.assertIsNone(cv.validate_years_of_experience_optional(None))
        self.assertEqual(
            cv.validate_years_of_experience_optional(Decimal("5.5")),
            Decimal("5.5"),
        )
        with self.assertRaises(ValueError):
            cv.validate_years_of_experience_optional(81)

    def test_validate_expected_joining_optional_null_and_empty(self):
        self.assertIsNone(cv.validate_expected_joining_optional(None))
        self.assertIsNone(cv.validate_expected_joining_optional(""))

    def test_validate_expected_joining_optional_today_and_future(self):
        today = cv.timezone.localdate()
        tomorrow = today + timedelta(days=1)
        self.assertEqual(cv.validate_expected_joining_optional(today), today)
        self.assertEqual(cv.validate_expected_joining_optional(today.isoformat()), today)
        self.assertEqual(cv.validate_expected_joining_optional(tomorrow), tomorrow)

    def test_validate_expected_joining_optional_past(self):
        today = cv.timezone.localdate()
        yesterday = today - timedelta(days=1)
        with self.assertRaisesMessage(ValueError, cv.EXPECTED_JOINING_PAST_MESSAGE):
            cv.validate_expected_joining_optional(yesterday)


class CandidatePhoneWriteSerializerTests(TestCase):
    def _serializer(self, phone: str, email: str) -> CandidateCreateUpdateSerializer:
        return CandidateCreateUpdateSerializer(
            data={"full_name": "Phone User", "primary_email": email, "phone": phone}
        )

    def test_accepts_example_india_and_national_formats(self):
        cases = (
            ("+911234567890", "+911234567890", "phone.example@example.com"),
            ("9876543210", "+919876543210", "phone.national@example.com"),
            ("+1-202-555-0100", "+12025550100", "phone.us@example.com"),
        )
        for raw, expected, email in cases:
            with self.subTest(phone=raw):
                serializer = self._serializer(raw, email)
                self.assertTrue(serializer.is_valid(), serializer.errors)
                self.assertEqual(serializer.validated_data["phone"], expected)

    def test_rejects_incomplete_and_garbage_values(self):
        for raw in ("+91", "123", "abc123"):
            with self.subTest(phone=raw):
                serializer = self._serializer(raw, f"bad.{raw}@example.com")
                self.assertFalse(serializer.is_valid())
                self.assertEqual(str(serializer.errors["phone"][0]), INVALID_PHONE_MESSAGE)
