from django.test import SimpleTestCase

from apps.email_sync.services.bulk_email_security_service import (
    contains_header_injection,
    sanitize_email_subject,
    sanitize_recipient_address,
)


class BulkEmailSecurityServiceTests(SimpleTestCase):
    def test_sanitize_email_subject_strips_crlf(self):
        subject = "Hello\r\nBcc: attacker@evil.com"
        cleaned = sanitize_email_subject(subject)
        self.assertNotIn("\r", cleaned)
        self.assertNotIn("\n", cleaned)
        self.assertIn("Bcc:", cleaned)

    def test_sanitize_recipient_address_rejects_crlf(self):
        with self.assertRaises(ValueError):
            sanitize_recipient_address("alice@example.com\r\nBcc: evil@example.com")

    def test_contains_header_injection_detects_control_chars(self):
        self.assertTrue(contains_header_injection("subject\x00inject"))
