from unittest import mock

from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from django.http import Http404
from django.test import SimpleTestCase, override_settings

from core.download_filenames import jd_filename, resume_filename, resume_zip_member, sanitize_part
from core.file_stream import build_inline_file_response, storage_file_exists
from core.storage_errors import StorageConfigurationError


class StorageFileExistsTests(SimpleTestCase):
    def test_returns_false_when_name_is_empty(self):
        field = mock.Mock()
        field.name = ""
        self.assertFalse(storage_file_exists(field))

    def test_returns_true_when_storage_reports_exists(self):
        field = mock.Mock()
        field.name = "jd_descriptions/sample.docx"
        field.storage.exists.return_value = True
        self.assertTrue(storage_file_exists(field))


@override_settings(
    USE_S3=False,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
)
class BuildInlineFileResponseTests(SimpleTestCase):
    def test_raises_404_when_field_is_empty(self):
        with self.assertRaises(Http404) as ctx:
            build_inline_file_response(
                None,
                empty_field_message="No job description file is attached.",
            )
        self.assertEqual(str(ctx.exception), "No job description file is attached.")

    def test_raises_404_when_storage_object_missing(self):
        storage = FileSystemStorage()
        with mock.patch.object(storage, "exists", return_value=False):
            field = mock.Mock()
            field.name = "jd_descriptions/missing.docx"
            field.storage = storage
            with self.assertRaises(Http404) as ctx:
                build_inline_file_response(
                    field,
                    missing_storage_message="Job description file no longer exists in storage.",
                )
        self.assertEqual(str(ctx.exception), "Job description file no longer exists in storage.")

    def test_streams_existing_local_file(self):
        storage = FileSystemStorage()
        name = "jd_descriptions/preview.txt"
        storage.save(name, ContentFile(b"hello jd"))
        field = mock.Mock()
        field.name = name
        field.storage = storage
        field.open = mock.Mock(side_effect=lambda mode: storage.open(name, mode))

        response = build_inline_file_response(field, default_basename="preview.txt")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"hello jd", b"".join(response.streaming_content))

    def test_uses_download_basename_when_provided(self):
        storage = FileSystemStorage()
        name = "jd_descriptions/preview.txt"
        storage.save(name, ContentFile(b"hello jd"))
        field = mock.Mock()
        field.name = name
        field.storage = storage
        field.open = mock.Mock(side_effect=lambda mode: storage.open(name, mode))

        response = build_inline_file_response(
            field,
            download_basename="Acme-Corp-Software-Engineer.txt",
        )
        self.assertIn('filename="Acme-Corp-Software-Engineer.txt"', response["Content-Disposition"])

    def test_open_file_not_found_maps_to_404(self):
        storage = FileSystemStorage()
        field = mock.Mock()
        field.name = "jd_descriptions/open-missing.docx"
        field.storage = storage
        with mock.patch.object(storage, "exists", return_value=True):
            field.open = mock.Mock(side_effect=FileNotFoundError("missing"))
            with self.assertRaises(Http404) as ctx:
                build_inline_file_response(
                    field,
                    missing_storage_message="Job description file no longer exists in storage.",
                )
        self.assertEqual(str(ctx.exception), "Job description file no longer exists in storage.")

    def test_client_error_404_maps_to_404(self):
        try:
            from botocore.exceptions import ClientError
        except ImportError:
            self.skipTest("botocore not installed")

        storage = mock.Mock()
        storage.__class__.__name__ = "S3Storage"
        field = mock.Mock()
        field.name = "jd_descriptions/s3-missing.docx"
        field.storage = storage
        storage.exists.return_value = True
        storage.open = mock.Mock(
            side_effect=ClientError(
                {"Error": {"Code": "404", "Message": "Not Found"}},
                "HeadObject",
            )
        )
        field.open = mock.Mock(
            side_effect=ClientError(
                {"Error": {"Code": "404", "Message": "Not Found"}},
                "HeadObject",
            )
        )

        with self.assertRaises(Http404):
            build_inline_file_response(field)

    def test_invalid_access_key_on_open_raises_storage_configuration_error(self):
        try:
            from botocore.exceptions import ClientError
        except ImportError:
            self.skipTest("botocore not installed")

        storage = mock.Mock()
        storage.__class__.__name__ = "S3Storage"
        field = mock.Mock()
        field.name = "resumes/bad-creds.pdf"
        field.storage = storage
        storage.exists.return_value = True
        field.open = mock.Mock(
            side_effect=ClientError(
                {"Error": {"Code": "InvalidAccessKeyId", "Message": "Bad key"}},
                "GetObject",
            )
        )

        with self.assertRaises(StorageConfigurationError):
            build_inline_file_response(field)


class DownloadFilenamesTests(SimpleTestCase):
    @mock.patch("core.download_filenames.timezone.localdate")
    def test_resume_filename_uses_localdate_and_sanitized_name(self, mock_localdate):
        from datetime import date

        mock_localdate.return_value = date(2026, 9, 1)
        self.assertEqual(
            resume_filename("John O'Brien (Sr.)", "resumes/jane.pdf"),
            "2026-09-01-John-O-Brien-Sr.pdf",
        )

    def test_jd_filename_sanitizes_company_and_title_independently(self):
        self.assertEqual(
            jd_filename("ABC & Co. Ltd!", "HR / Intern", "jd_descriptions/spec.docx"),
            "ABC-Co-Ltd-HR-Intern.docx",
        )

    def test_jd_filename_falls_back_when_company_missing(self):
        self.assertEqual(
            jd_filename(None, "Software Engineer", "jd.pdf"),
            "Company-Software-Engineer.pdf",
        )

    def test_sanitize_part_never_returns_empty(self):
        self.assertEqual(sanitize_part("!!!", "Candidate"), "Candidate")

    @mock.patch("core.download_filenames.timezone.localdate")
    def test_resume_zip_member_deduplicates_collisions(self, mock_localdate):
        from datetime import date

        mock_localdate.return_value = date(2026, 9, 1)
        used: set[str] = set()
        first = resume_zip_member("John Doe", None, 1, "a.pdf", used)
        second = resume_zip_member("John Doe", None, 2, "b.pdf", used)
        self.assertEqual(first, "2026-09-01-John-Doe.pdf")
        self.assertEqual(second, "2026-09-01-John-Doe-2.pdf")
