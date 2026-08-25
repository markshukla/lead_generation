"""Tests for storage key encoding and basename sanitization."""

from django.test import SimpleTestCase

from core.storage_key_utils import encode_object_key_for_api, sanitize_storage_basename


class EncodeObjectKeyForApiTests(SimpleTestCase):
    def test_encodes_unicode_em_dash_in_segment(self):
        key = "attachments/2026/05/28/319feeb5_Manoj Burji – Qa Automation Engineer_CV (1).pdf"
        encoded = encode_object_key_for_api(key)
        self.assertNotIn("–", encoded)
        self.assertIn("%E2%80%93", encoded)
        self.assertTrue(encoded.startswith("attachments/2026/05/28/"))

    def test_preserves_slashes(self):
        key = "resumes/2026/01/01/abc_test.pdf"
        self.assertEqual(encode_object_key_for_api(key), key)

    def test_encodes_spaces(self):
        key = "attachments/file name.pdf"
        self.assertEqual(encode_object_key_for_api(key), "attachments/file%20name.pdf")


class SanitizeStorageBasenameTests(SimpleTestCase):
    def test_ascii_safe_unchanged(self):
        name, sanitized = sanitize_storage_basename("report_v2.pdf")
        self.assertEqual(name, "report_v2.pdf")
        self.assertFalse(sanitized)

    def test_unicode_produces_deterministic_hash_suffix(self):
        original = "Manoj Burji – Qa Automation Engineer_CV (1).pdf"
        name1, was1 = sanitize_storage_basename(original)
        name2, was2 = sanitize_storage_basename(original)
        self.assertTrue(was1)
        self.assertEqual(name1, name2)
        self.assertNotIn("–", name1)
        self.assertTrue(name1.endswith(".pdf"))

    def test_different_names_do_not_collide(self):
        a, _ = sanitize_storage_basename("Manoj Burji – CV.pdf")
        b, _ = sanitize_storage_basename("Manoj Burji - CV.pdf")
        self.assertNotEqual(a, b)
