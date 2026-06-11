from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, SimpleTestCase, override_settings

from apps.candidates.services.resume_parser import ResumeParseError
from core.upload_limits import (
    get_max_resume_file_bytes,
    get_resume_bulk_max_total_bytes,
    public_upload_config,
    resume_file_too_large_message,
    validate_resume_file_size,
)


class UploadLimitsTests(SimpleTestCase):
    @override_settings(MAX_RESUME_FILE_SIZE_MB=10)
    def test_max_resume_bytes(self):
        self.assertEqual(get_max_resume_file_bytes(), 10 * 1024 * 1024)

    @override_settings(MAX_RESUME_FILE_SIZE_MB=10, RESUME_BULK_MAX_FILES=20, RESUME_BULK_MAX_TOTAL_BYTES=0)
    def test_bulk_total_defaults_to_per_file_times_count(self):
        self.assertEqual(get_resume_bulk_max_total_bytes(), 20 * 10 * 1024 * 1024)

    @override_settings(MAX_RESUME_FILE_SIZE_MB=2)
    def test_validate_resume_file_size_rejects_oversize(self):
        uploaded = SimpleUploadedFile("big.pdf", b"x" * (2 * 1024 * 1024 + 1))
        with self.assertRaises(ResumeParseError) as ctx:
            validate_resume_file_size(uploaded)
        self.assertIn(resume_file_too_large_message(), str(ctx.exception))

    @override_settings(MAX_RESUME_FILE_SIZE_MB=5)
    def test_public_upload_config_payload(self):
        payload = public_upload_config()
        self.assertEqual(payload["uploads"]["max_resume_file_size_mb"], 5.0)
        self.assertEqual(payload["uploads"]["max_resume_file_bytes"], 5 * 1024 * 1024)

    def test_public_config_endpoint(self):
        client = Client()
        response = client.get("/config/public/")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["success"])
        self.assertIn("uploads", body["data"])
        self.assertIn("max_resume_file_bytes", body["data"]["uploads"])
