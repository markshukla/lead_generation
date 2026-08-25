import io
import tempfile
import zipfile
from pathlib import Path
from unittest import mock

from django.core.management import call_command
from django.test import TestCase, override_settings

from core.management.commands.migrate_s3_to_supabase import MappingRecord, ReadOnlyS3Client


class _FakeBody:
    def __init__(self, data: bytes):
        self._data = data

    def read(self, _size: int = -1):
        return self._data


@override_settings(
    USE_S3=False,
    USE_LOCAL_MEDIA=False,
    SUPABASE_URL="https://project.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY="service-role-key",
    SUPABASE_STORAGE_BUCKET="lead-gen",
    PUBLIC_MEDIA_LOCATION="media",
)
class MigrateS3ToSupabaseCommandTests(TestCase):
    def _build_s3_client(self, objects):
        client = mock.Mock()
        paginator = mock.Mock()
        paginator.paginate.return_value = [{"Contents": list(objects)}]
        client.get_paginator.return_value = paginator
        client.head_object.side_effect = lambda Bucket, Key: {
            "ContentLength": len(f"bytes:{Key}".encode()),
            "ContentType": "application/pdf",
        }
        client.get_object.side_effect = lambda Bucket, Key: {"Body": _FakeBody(f"bytes:{Key}".encode())}
        client.delete_object.side_effect = AssertionError("delete_object must never be called")
        client.delete_objects.side_effect = AssertionError("delete_objects must never be called")
        client.copy_object.side_effect = AssertionError("copy_object must never be called")
        client.put_object.side_effect = AssertionError("put_object must never be called")
        return client

    def _mapping(self, **overrides):
        data = {
            "category": "candidate_resume",
            "owner_model": "candidates.Candidate",
            "owner_id": "1",
            "field_name": "resume",
            "source_key": "resumes/abc.pdf",
            "relative_key": "resumes/abc.pdf",
            "target_object_key": "media/resumes/abc.pdf",
        }
        data.update(overrides)
        return MappingRecord(**data)

    @mock.patch("core.management.commands.migrate_s3_to_supabase.Command._collect_mapping_records")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.validate_supabase_config")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.s3_helper.validate_s3_config")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.s3_helper.get_s3_client")
    def test_dry_run_reports_provider_aware_mapping_and_unmapped_objects(
        self,
        mock_get_s3_client,
        _mock_validate_s3,
        _mock_validate_supabase,
        mock_collect_mapping_records,
    ):
        mock_get_s3_client.return_value = self._build_s3_client(
            [
                {"Key": "resumes/abc.pdf", "Size": 12},
                {"Key": "resumes/orphan.pdf", "Size": 21},
            ]
        )
        mock_collect_mapping_records.return_value = [self._mapping()]

        out = io.StringIO()
        call_command("migrate_s3_to_supabase", "--dry-run", stdout=out)
        output = out.getvalue()

        self.assertIn("resumes/abc.pdf -> candidates.Candidate#1 -> resume -> media/resumes/abc.pdf -> 12 -> mapped", output)
        self.assertIn("resumes/orphan.pdf -> - -> - -> - -> 21 -> unmapped", output)
        self.assertIn("Mapped: 1", output)
        self.assertIn("Unmapped: 1", output)
        self.assertIn("Uploaded: 0", output)
        self.assertIn("S3 source modified = 0", output)

    @mock.patch("core.management.commands.migrate_s3_to_supabase.Command._collect_mapping_records")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.download_file")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.get_file_size")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.storage_file_exists")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.upload_bytes")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.validate_supabase_config")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.s3_helper.validate_s3_config")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.s3_helper.get_s3_client")
    def test_copy_uses_db_relative_key_and_writes_zip(
        self,
        mock_get_s3_client,
        _mock_validate_s3,
        _mock_validate_supabase,
        mock_upload_bytes,
        mock_storage_exists,
        mock_get_file_size,
        mock_download_file,
        mock_collect_mapping_records,
    ):
        key = "resumes/abc.pdf"
        payload = f"bytes:{key}".encode()
        mock_get_s3_client.return_value = self._build_s3_client([{"Key": key, "Size": len(payload)}])
        mock_collect_mapping_records.return_value = [self._mapping()]
        mock_storage_exists.side_effect = [False, True]
        mock_get_file_size.return_value = len(payload)
        mock_download_file.return_value = payload

        with tempfile.TemporaryDirectory() as tmpdir:
            zip_path = Path(tmpdir) / "backup.zip"
            out = io.StringIO()
            call_command(
                "migrate_s3_to_supabase",
                "--backup-zip",
                str(zip_path),
                stdout=out,
            )

            mock_upload_bytes.assert_called_once_with(
                payload,
                "resumes/abc.pdf",
                content_type="application/pdf",
                upsert=False,
            )
            self.assertTrue(zip_path.exists())
            with zipfile.ZipFile(zip_path, "r") as archive:
                self.assertIn(key, archive.namelist())
                self.assertEqual(archive.read(key), payload)

            output = out.getvalue()
            self.assertIn("Uploaded: 1", output)
            self.assertIn("ZIP backed up: 1", output)
            self.assertIn("Hash/checksum mismatches: 0", output)

    @mock.patch("core.management.commands.migrate_s3_to_supabase.Command._collect_mapping_records")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.download_file")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.get_file_size")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.storage_file_exists")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.upload_bytes")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.validate_supabase_config")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.s3_helper.validate_s3_config")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.s3_helper.get_s3_client")
    def test_skip_existing_checks_target_key_without_overwrite(
        self,
        mock_get_s3_client,
        _mock_validate_s3,
        _mock_validate_supabase,
        mock_upload_bytes,
        mock_storage_exists,
        mock_get_file_size,
        mock_download_file,
        mock_collect_mapping_records,
    ):
        key = "offer_letters/keep.pdf"
        payload = f"bytes:{key}".encode()
        mock_get_s3_client.return_value = self._build_s3_client([{"Key": key, "Size": len(payload)}])
        mock_collect_mapping_records.return_value = [
            self._mapping(
                category="candidate_offer_letter",
                field_name="offer_letter",
                source_key=key,
                relative_key=key,
                target_object_key=f"media/{key}",
            )
        ]
        mock_storage_exists.return_value = True
        mock_get_file_size.return_value = len(payload)
        mock_download_file.return_value = payload

        out = io.StringIO()
        call_command("migrate_s3_to_supabase", "--skip-existing", stdout=out)

        mock_upload_bytes.assert_not_called()
        output = out.getvalue()
        self.assertIn("Already existed: 1", output)
        self.assertIn("Uploaded: 0", output)

    @mock.patch("core.management.commands.migrate_s3_to_supabase.Command._resolve_failure_log_path", return_value=None)
    @mock.patch("core.management.commands.migrate_s3_to_supabase.Command._collect_mapping_records")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.upload_bytes")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.validate_supabase_config")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.s3_helper.validate_s3_config")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.s3_helper.get_s3_client")
    def test_ambiguous_candidate_resume_mapping_never_uploads(
        self,
        mock_get_s3_client,
        _mock_validate_s3,
        _mock_validate_supabase,
        mock_upload_bytes,
        mock_collect_mapping_records,
        _mock_failure_log,
    ):
        key = "resumes/shared.pdf"
        mock_get_s3_client.return_value = self._build_s3_client([{"Key": key, "Size": 11}])
        mock_collect_mapping_records.return_value = [
            self._mapping(owner_id="1", source_key=key, relative_key=key, target_object_key=f"media/{key}"),
            self._mapping(owner_id="2", source_key=key, relative_key=key, target_object_key=f"media/{key}"),
        ]

        out = io.StringIO()
        with self.assertRaisesMessage(Exception, "Migration completed with failures"):
            call_command("migrate_s3_to_supabase", stdout=out)

        mock_upload_bytes.assert_not_called()
        output = out.getvalue()
        self.assertIn("Ambiguous: 1", output)
        self.assertIn("Cross-mapped resumes: 1", output)

    @mock.patch("core.management.commands.migrate_s3_to_supabase.Command._resolve_failure_log_path", return_value=None)
    @mock.patch("core.management.commands.migrate_s3_to_supabase.Command._collect_mapping_records")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.validate_supabase_config")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.s3_helper.validate_s3_config")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.s3_helper.get_s3_client")
    def test_missing_db_backed_source_is_reported(
        self,
        mock_get_s3_client,
        _mock_validate_s3,
        _mock_validate_supabase,
        mock_collect_mapping_records,
        _mock_failure_log,
    ):
        mock_get_s3_client.return_value = self._build_s3_client([])
        mock_collect_mapping_records.return_value = [
            self._mapping(
                category="job_jd",
                owner_model="jobs.JobDescription",
                owner_id="7",
                field_name="jd_description",
                source_key="jd_descriptions/missing.pdf",
                relative_key="jd_descriptions/missing.pdf",
                target_object_key="media/jd_descriptions/missing.pdf",
            )
        ]

        out = io.StringIO()
        with self.assertRaisesMessage(Exception, "Migration completed with failures"):
            call_command("migrate_s3_to_supabase", stdout=out)

        output = out.getvalue()
        self.assertIn("source-missing-db-ref", output)
        self.assertIn("Missing: 1", output)

    @mock.patch("core.management.commands.migrate_s3_to_supabase.Command._resolve_failure_log_path", return_value=None)
    @mock.patch("core.management.commands.migrate_s3_to_supabase.Command._collect_mapping_records")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.storage_file_exists", return_value=False)
    @mock.patch(
        "core.management.commands.migrate_s3_to_supabase.supabase_helper.upload_bytes",
        side_effect=RuntimeError("upload failed"),
    )
    @mock.patch("core.management.commands.migrate_s3_to_supabase.supabase_helper.validate_supabase_config")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.s3_helper.validate_s3_config")
    @mock.patch("core.management.commands.migrate_s3_to_supabase.s3_helper.get_s3_client")
    def test_failed_upload_does_not_mutate_s3_source(
        self,
        mock_get_s3_client,
        _mock_validate_s3,
        _mock_validate_supabase,
        _mock_upload_bytes,
        _mock_exists,
        mock_collect_mapping_records,
        _mock_failure_log,
    ):
        key = "attachments/file.pdf"
        client = self._build_s3_client([{"Key": key, "Size": 11}])
        mock_get_s3_client.return_value = client
        mock_collect_mapping_records.return_value = [
            self._mapping(
                category="email_attachment",
                owner_model="email_sync.EmailLog",
                owner_id="99",
                field_name="attachments[0]",
                source_key=key,
                relative_key=key,
                target_object_key=f"media/{key}",
            )
        ]

        with self.assertRaisesMessage(Exception, "Migration completed with failures"):
            call_command("migrate_s3_to_supabase")

        client.delete_object.assert_not_called()
        client.delete_objects.assert_not_called()
        client.copy_object.assert_not_called()
        client.put_object.assert_not_called()

    def test_read_only_s3_client_blocks_mutation_methods(self):
        wrapped = ReadOnlyS3Client(mock.Mock())

        with self.assertRaises(AttributeError):
            wrapped.delete_object
