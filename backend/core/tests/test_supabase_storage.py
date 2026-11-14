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
            upsert=False,
        )

    def test_save_uses_available_name_when_object_exists(self):
        content = ContentFile(b"resume-bytes")
        content.content_type = "application/pdf"

        from unittest import mock

        with mock.patch.object(self.storage, "exists", side_effect=[True, False]):
            with mock.patch(
                "core.storage.supabase_storage.supabase_helper.upload_bytes",
                side_effect=lambda data, name, **kwargs: name,
            ) as upload:
                saved_name = self.storage.save("resumes/test.pdf", content)

        self.assertNotEqual(saved_name, "resumes/test.pdf")
        self.assertTrue(saved_name.startswith("resumes/test_"))
        upload.assert_called_once_with(
            b"resume-bytes",
            saved_name,
            content_type="application/pdf",
            upsert=False,
        )

    def test_open_downloads_bytes_from_supabase_helper(self):
        from unittest import mock

        with mock.patch("core.storage.supabase_storage.supabase_helper.download_file", return_value=b"file-data") as download:
            opened = self.storage._open("resumes/test.pdf")

        self.assertEqual(opened.read(), b"file-data")
        download.assert_called_once_with("resumes/test.pdf")

    def test_delete_is_a_no_op(self):
        from unittest import mock

        with mock.patch("core.storage.supabase_storage.supabase_helper.delete_file", return_value=True) as delete:
            self.storage.delete("resumes/test.pdf")

        delete.assert_not_called()

    def test_exists_delegates_to_supabase_helper(self):
        from unittest import mock

        with mock.patch("core.storage.supabase_storage.supabase_helper.storage_file_exists", return_value=True) as exists:
            self.assertTrue(self.storage.exists("resumes/test.pdf"))

        exists.assert_called_once_with("resumes/test.pdf")

    def test_url_returns_stable_media_path(self):
        self.assertEqual(self.storage.url("resumes/test.pdf"), "/media/resumes/test.pdf")
