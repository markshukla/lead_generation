"""Unit tests for `candidate_validation` (no DB)."""

from datetime import timedelta
from decimal import Decimal

from django.test import SimpleTestCase

from apps.candidates import candidate_validation as cv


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
