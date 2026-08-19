from django.core.files.base import ContentFile
from django.test import SimpleTestCase, override_settings

from core.storage.supabase_storage import SupabaseStorage


@override_settings(MEDIA_URL="/media/")
class SupabaseStorageTests(SimpleTestCase):
    def setUp(self):
        self.storage = SupabaseStorage()

    def test_save_delegates_to_supabase_helper(self):
        content = ContentFile(b"resume-bytes")
        content.content_type = "application/pdf"

        from unittest import mock

        with mock.patch("core.storage.supabase_storage.supabase_helper.upload_bytes", return_value="resumes/test.pdf") as upload:
            saved_name = self.storage._save("resumes/test.pdf", content)

        self.assertEqual(saved_name, "resumes/test.pdf")
        upload.assert_called_once_with(
            b"resume-bytes",
            "resumes/test.pdf",
            content_type="application/pdf",
            upsert=True,
        )

    def test_open_downloads_bytes_from_supabase_helper(self):
        from unittest import mock

        with mock.patch("core.storage.supabase_storage.supabase_helper.download_file", return_value=b"file-data") as download:
            opened = self.storage._open("resumes/test.pdf")

        self.assertEqual(opened.read(), b"file-data")
        download.assert_called_once_with("resumes/test.pdf")

    def test_delete_delegates_to_supabase_helper(self):
        from unittest import mock

        with mock.patch("core.storage.supabase_storage.supabase_helper.delete_file", return_value=True) as delete:
            self.storage.delete("resumes/test.pdf")

        delete.assert_called_once_with("resumes/test.pdf")

    def test_exists_delegates_to_supabase_helper(self):
        from unittest import mock

        with mock.patch("core.storage.supabase_storage.supabase_helper.storage_file_exists", return_value=True) as exists:
            self.assertTrue(self.storage.exists("resumes/test.pdf"))

        exists.assert_called_once_with("resumes/test.pdf")

    def test_url_returns_stable_media_path(self):
        self.assertEqual(self.storage.url("resumes/test.pdf"), "/media/resumes/test.pdf")
