from datetime import datetime, timezone as dt_timezone

from django.test import SimpleTestCase

from core.storage_paths import build_dated_storage_path


class BuildDatedStoragePathTests(SimpleTestCase):
    FIXED_NOW = datetime(2026, 8, 19, 12, 30, tzinfo=dt_timezone.utc)

    def test_builds_dated_path_with_uuid_prefix(self):
        path = build_dated_storage_path("attachments", "report.pdf", now=self.FIXED_NOW)

        self.assertTrue(path.startswith("attachments/2026/08/19/"))
        self.assertTrue(path.endswith("_report.pdf"))
        unique_part = path.rsplit("/", maxsplit=1)[-1]
        self.assertRegex(unique_part, r"^[0-9a-f]{8}_report\.pdf$")

    def test_zero_pads_month_and_day(self):
        path = build_dated_storage_path(
            "resumes",
            "cv.pdf",
            now=datetime(2026, 1, 5, tzinfo=dt_timezone.utc),
        )

        self.assertTrue(path.startswith("resumes/2026/01/05/"))

    def test_supports_middle_segment(self):
        path = build_dated_storage_path(
            "email_attachments",
            "file.pdf",
            now=self.FIXED_NOW,
            middle_segment="msg-123",
        )

        self.assertTrue(path.startswith("email_attachments/2026/08/19/msg-123/"))
        self.assertTrue(path.endswith("_file.pdf"))

    def test_basenames_filename_and_strips_folder_prefix(self):
        path = build_dated_storage_path(
            "offer_letters/",
            r"uploads\signed.pdf",
            now=self.FIXED_NOW,
        )

        self.assertTrue(path.startswith("offer_letters/2026/08/19/"))
        self.assertTrue(path.endswith("_signed.pdf"))
        self.assertNotIn("\\", path)

    def test_sanitizes_unicode_basename_for_new_uploads(self):
        path = build_dated_storage_path(
            "attachments",
            "Manoj Burji – Qa.pdf",
            now=self.FIXED_NOW,
        )

        leaf = path.rsplit("/", maxsplit=1)[-1]
        self.assertNotIn("–", leaf)
        self.assertTrue(leaf.endswith(".pdf"))
