"""Unit tests for `candidate_validation` (no DB)."""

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

    def test_validate_secondary_emails_list(self):
        primary = "a@b.com"
        out = cv.validate_secondary_emails_list(["x@y.com", "X@Y.COM", "  "], primary)
        self.assertEqual(out, ["x@y.com"])
        with self.assertRaises(ValueError):
            cv.validate_secondary_emails_list(["a@b.com"], primary)

    def test_validate_years_of_experience_optional(self):
        self.assertIsNone(cv.validate_years_of_experience_optional(None))
        self.assertEqual(
            cv.validate_years_of_experience_optional(Decimal("5.5")),
            Decimal("5.5"),
        )
        with self.assertRaises(ValueError):
            cv.validate_years_of_experience_optional(81)

    def test_validate_notes_optional(self):
        cv.validate_notes_optional("ok")
        with self.assertRaises(ValueError):
            cv.validate_notes_optional("x" * (cv.NOTES_MAX_LEN + 1))
