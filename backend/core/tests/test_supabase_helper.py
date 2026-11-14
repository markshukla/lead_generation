from unittest import mock

from django.test import SimpleTestCase, override_settings

from core import s3_helper, supabase_helper
from core.storage_errors import StorageConfigurationError, StorageObjectNotFoundError
from core.storage_key_utils import encode_object_key_for_api


class _SupabaseAuthError(Exception):
    status_code = 401


@override_settings(
    USE_S3=False,
    USE_LOCAL_MEDIA=False,
    SUPABASE_URL="https://project.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY="service-role-key",
    SUPABASE_STORAGE_BUCKET="test-bucket",
    PUBLIC_MEDIA_LOCATION="",
)
class SupabaseHelperTests(SimpleTestCase):
    def setUp(self):
        supabase_helper._supabase_config_validated = False
        supabase_helper._client_cache = None

    def _build_client_and_bucket(self):
        bucket = mock.Mock()
        client = mock.Mock()
        client.from_.return_value = bucket
        return client, bucket

    @mock.patch("core.supabase_helper.SyncStorageClient")
    def test_upload_bytes_uses_bucket_root_object_key(self, mock_storage_client):
        client, bucket = self._build_client_and_bucket()
        mock_storage_client.return_value = client

        saved_name = supabase_helper.upload_bytes(
            b"%PDF-1.4",
            "resumes/test.pdf",
            content_type="application/pdf",
        )

        self.assertEqual(saved_name, "resumes/test.pdf")
        bucket.upload.assert_called_once_with(
            encode_object_key_for_api("resumes/test.pdf"),
            b"%PDF-1.4",
            file_options={"content-type": "application/pdf", "upsert": "false"},
        )

    @mock.patch("core.supabase_helper.SyncStorageClient")
    def test_delete_file_is_a_no_op(self, mock_storage_client):
        client, bucket = self._build_client_and_bucket()
        mock_storage_client.return_value = client

        deleted = supabase_helper.delete_file("resumes/delete-me.pdf")

        self.assertFalse(deleted)
        bucket.remove.assert_not_called()

    @mock.patch("core.supabase_helper.SyncStorageClient")
    def test_exists_checks_storage_list_result(self, mock_storage_client):
        client, bucket = self._build_client_and_bucket()
        bucket.list.return_value = [{"name": "test.pdf"}]
        mock_storage_client.return_value = client

        self.assertTrue(supabase_helper.storage_file_exists("resumes/test.pdf"))
        bucket.list.assert_called_once_with("resumes", {"search": "test.pdf"})

    @mock.patch("core.supabase_helper.SyncStorageClient")
    def test_download_file_returns_bytes(self, mock_storage_client):
        client, bucket = self._build_client_and_bucket()
        bucket.download.return_value = b"hello"
        mock_storage_client.return_value = client

        data = supabase_helper.download_file("resumes/test.pdf")

        self.assertEqual(data, b"hello")
        bucket.download.assert_called_once_with(encode_object_key_for_api("resumes/test.pdf"))

    @mock.patch("core.supabase_helper.SyncStorageClient")
    def test_generate_signed_private_url_expands_relative_signed_path(self, mock_storage_client):
        client, bucket = self._build_client_and_bucket()
        bucket.list.return_value = [{"name": "test.pdf"}]
        bucket.create_signed_url.return_value = {
            "signedURL": "/storage/v1/object/sign/test-bucket/resumes/test.pdf?token=abc"
        }
        mock_storage_client.return_value = client

        url = supabase_helper.generate_signed_private_url("resumes/test.pdf")

        self.assertEqual(
            url,
            "https://project.supabase.co/storage/v1/object/sign/test-bucket/resumes/test.pdf?token=abc",
        )

    @mock.patch("core.supabase_helper.SyncStorageClient")
    def test_upload_attachment_to_supabase_uses_dated_path(self, mock_storage_client):
        client, bucket = self._build_client_and_bucket()
        mock_storage_client.return_value = client

        with mock.patch(
            "core.supabase_helper.build_dated_storage_path",
            return_value="attachments/2026/08/19/abcd1234_report.pdf",
        ) as build_path:
            saved = supabase_helper.upload_attachment_to_supabase(
                b"csv-data",
                "report.pdf",
                folder_prefix="attachments",
            )

        self.assertEqual(saved, "attachments/2026/08/19/abcd1234_report.pdf")
        build_path.assert_called_once_with("attachments", "report.pdf")
        bucket.upload.assert_called_once()
        self.assertEqual(
            bucket.upload.call_args.kwargs["file_options"]["upsert"],
            "false",
        )

    @override_settings(SUPABASE_URL="", SUPABASE_SERVICE_ROLE_KEY="", SUPABASE_STORAGE_BUCKET="")
    def test_missing_configuration_raises_storage_configuration_error(self):
        supabase_helper._supabase_config_validated = False
        supabase_helper._client_cache = None

        with self.assertRaises(StorageConfigurationError):
            supabase_helper.generate_signed_private_url("resumes/test.pdf")

    @mock.patch("core.supabase_helper.SyncStorageClient")
    def test_invalid_credentials_raise_storage_configuration_error(self, mock_storage_client):
        client, bucket = self._build_client_and_bucket()
        bucket.download.side_effect = _SupabaseAuthError("invalid jwt")
        mock_storage_client.return_value = client

        with self.assertRaises(StorageConfigurationError):
            supabase_helper.download_file("resumes/test.pdf")

    def test_extract_storage_key_handles_supabase_signed_url(self):
        key = supabase_helper.extract_storage_key(
            "https://project.supabase.co/storage/v1/object/sign/test-bucket/resumes/test.pdf?token=abc"
        )
        self.assertEqual(key, "resumes/test.pdf")

    @mock.patch("core.supabase_helper.SyncStorageClient")
    def test_signed_url_returns_none_when_object_missing(self, mock_storage_client):
        client, bucket = self._build_client_and_bucket()
        bucket.list.return_value = []
        mock_storage_client.return_value = client

        url = supabase_helper.generate_signed_private_url("resumes/missing.pdf")

        self.assertIsNone(url)
        bucket.create_signed_url.assert_not_called()

    @mock.patch("core.supabase_helper.SyncStorageClient")
    def test_download_raises_storage_object_not_found(self, mock_storage_client):
        client, bucket = self._build_client_and_bucket()

        class _NotFoundError(Exception):
            status_code = 404

        bucket.download.side_effect = _NotFoundError("Object not found")
        mock_storage_client.return_value = client

        with self.assertRaises(StorageObjectNotFoundError) as ctx:
            supabase_helper.download_file("resumes/missing.pdf")
        self.assertEqual(ctx.exception.storage_key, "resumes/missing.pdf")

    @mock.patch("core.supabase_helper.SyncStorageClient")
    def test_upload_encodes_unicode_filename(self, mock_storage_client):
        client, bucket = self._build_client_and_bucket()
        mock_storage_client.return_value = client
        key = "attachments/2026/05/28/file – name.pdf"
        supabase_helper.upload_bytes(b"data", key, content_type="application/pdf")
        uploaded_key = bucket.upload.call_args[0][0]
        self.assertNotIn("–", uploaded_key)
        self.assertIn("%E2%80%93", uploaded_key)


@override_settings(
    USE_S3=False,
    USE_LOCAL_MEDIA=False,
    SUPABASE_URL="https://project.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY="service-role-key",
    SUPABASE_STORAGE_BUCKET="test-bucket",
    PUBLIC_MEDIA_LOCATION="media",
)
class SupabaseLegacyMediaPrefixTests(SimpleTestCase):
    def test_extract_storage_key_strips_legacy_media_prefix(self):
        key = supabase_helper.extract_storage_key(
            "https://project.supabase.co/storage/v1/object/sign/test-bucket/media/resumes/test.pdf?token=abc"
        )
        self.assertEqual(key, "resumes/test.pdf")

    @mock.patch("core.supabase_helper.SyncStorageClient")
    def test_upload_bytes_honors_legacy_media_prefix(self, mock_storage_client):
        bucket = mock.Mock()
        client = mock.Mock()
        client.from_.return_value = bucket
        mock_storage_client.return_value = client
        supabase_helper._supabase_config_validated = False
        supabase_helper._client_cache = None

        supabase_helper.upload_bytes(b"hello", "resumes/test.pdf")

        bucket.upload.assert_called_once_with(
            encode_object_key_for_api("media/resumes/test.pdf"),
            b"hello",
            file_options={"content-type": "application/octet-stream", "upsert": "false"},
        )


class S3HelperDispatchTests(SimpleTestCase):
    @override_settings(USE_S3=False, USE_LOCAL_MEDIA=False)
    @mock.patch("core.supabase_helper.generate_signed_private_url", return_value="https://signed.example/file")
    def test_build_private_file_url_delegates_to_supabase_helper(self, mock_signed_url):
        value = s3_helper.build_private_file_url("resumes/test.pdf")

        self.assertEqual(value, "https://signed.example/file")
        mock_signed_url.assert_called_once_with("resumes/test.pdf", expires_in=3600)

    @override_settings(USE_S3=False, USE_LOCAL_MEDIA=False)
    @mock.patch("core.supabase_helper.generate_signed_private_url", return_value="https://signed.example/legacy")
    def test_build_private_file_url_legacy_s3_url_uses_supabase_signed_url(self, mock_signed_url):
        legacy = "https://techbeamleadgeneration.s3.amazonaws.com/whatsapp_media/1074958792152721.pdf"
        value = s3_helper.build_private_file_url(legacy)

        self.assertEqual(value, "https://signed.example/legacy")
        mock_signed_url.assert_called_once_with("whatsapp_media/1074958792152721.pdf", expires_in=3600)

    @override_settings(USE_S3=True, AWS_STORAGE_BUCKET_NAME="test-bucket", AWS_S3_REGION_NAME="ap-south-1")
    @mock.patch("core.s3_helper.get_s3_client")
    def test_build_private_file_url_use_s3_presigned(self, mock_get_client):
        mock_get_client.return_value.generate_presigned_url.return_value = "https://signed.s3/example"

        value = s3_helper.build_private_file_url("resumes/test.pdf")

        self.assertEqual(value, "https://signed.s3/example")
        mock_get_client.return_value.generate_presigned_url.assert_called_once()

    @override_settings(USE_LOCAL_MEDIA=True, MEDIA_URL="/media/")
    @mock.patch("core.s3_helper.default_storage")
    def test_build_private_file_url_uses_default_storage_for_local_paths(self, mock_default_storage):
        mock_default_storage.url.return_value = "/media/resumes/test.pdf"

        value = s3_helper.build_private_file_url("resumes/test.pdf")

        self.assertEqual(value, "/media/resumes/test.pdf")
        mock_default_storage.url.assert_called_once_with("resumes/test.pdf")

    def test_extract_s3_key_handles_legacy_s3_and_supabase_urls(self):
        self.assertEqual(
            s3_helper.extract_s3_key(
                "https://bucket.s3.ap-south-1.amazonaws.com/attachments/2026/06/18/file.pdf"
            ),
            "attachments/2026/06/18/file.pdf",
        )
        with self.settings(
            USE_S3=False,
            USE_LOCAL_MEDIA=False,
            SUPABASE_URL="https://project.supabase.co",
            SUPABASE_SERVICE_ROLE_KEY="service-role-key",
            SUPABASE_STORAGE_BUCKET="test-bucket",
            PUBLIC_MEDIA_LOCATION="media",
        ):
            self.assertEqual(
                s3_helper.extract_s3_key(
                    "https://project.supabase.co/storage/v1/object/sign/test-bucket/media/resumes/test.pdf?token=abc"
                ),
                "resumes/test.pdf",
            )

    @override_settings(USE_S3=False, USE_LOCAL_MEDIA=False)
    @mock.patch("core.supabase_helper.upload_attachment_to_supabase", return_value="attachments/file.pdf")
    def test_upload_attachment_routes_to_supabase_when_use_s3_false(self, mock_upload):
        saved = s3_helper.upload_attachment_to_s3(b"data", "file.pdf")

        self.assertEqual(saved, "attachments/file.pdf")
        mock_upload.assert_called_once()

    @mock.patch("core.s3_helper.build_dated_storage_path", return_value="attachments/2026/08/19/file.pdf")
    def test_build_attachment_relative_path_delegates_to_shared_builder(self, mock_build_path):
        path = s3_helper._build_attachment_relative_path("report.pdf", folder_prefix="attachments")

        self.assertEqual(path, "attachments/2026/08/19/file.pdf")
        mock_build_path.assert_called_once_with("attachments", "report.pdf")
