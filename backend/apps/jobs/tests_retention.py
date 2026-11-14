import tempfile
from datetime import timedelta
from io import StringIO
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.management import call_command
from django.test import SimpleTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.jobs.constants.retention import (
    JobSoftDeleteRetentionPolicy,
    get_job_soft_delete_retention_days,
    is_retention_enabled,
)
from apps.jobs.models import JobDescription
from apps.leads.models import Lead


class JobRetentionPolicyTests(SimpleTestCase):
    @override_settings(JOB_SOFT_DELETE_RETENTION_POLICY=None)
    def test_missing_setting_defaults_to_never(self):
        self.assertIs(
            JobSoftDeleteRetentionPolicy.from_settings(),
            JobSoftDeleteRetentionPolicy.NEVER,
        )
        self.assertIsNone(get_job_soft_delete_retention_days())
        self.assertFalse(is_retention_enabled())

    @override_settings(JOB_SOFT_DELETE_RETENTION_POLICY="")
    def test_empty_setting_defaults_to_never(self):
        self.assertIs(
            JobSoftDeleteRetentionPolicy.from_settings(),
            JobSoftDeleteRetentionPolicy.NEVER,
        )
        self.assertIsNone(get_job_soft_delete_retention_days())

    @override_settings(JOB_SOFT_DELETE_RETENTION_POLICY="invalid")
    def test_invalid_retention_policy_falls_back_to_never(self):
        with self.assertLogs("apps.jobs.constants.retention", level="WARNING") as logs:
            fallback_policy = JobSoftDeleteRetentionPolicy.from_settings()
        self.assertIs(fallback_policy, JobSoftDeleteRetentionPolicy.NEVER)
        self.assertIsNone(get_job_soft_delete_retention_days())
        self.assertFalse(is_retention_enabled())
        self.assertTrue(any("Invalid JOB_SOFT_DELETE_RETENTION_POLICY" in msg for msg in logs.output))

    @override_settings(JOB_SOFT_DELETE_RETENTION_POLICY=JobSoftDeleteRetentionPolicy.NEVER.value)
    def test_never_policy_disables_purge(self):
        self.assertIs(
            JobSoftDeleteRetentionPolicy.from_settings(),
            JobSoftDeleteRetentionPolicy.NEVER,
        )
        self.assertIsNone(get_job_soft_delete_retention_days())
        self.assertFalse(is_retention_enabled())

    @override_settings(JOB_SOFT_DELETE_RETENTION_POLICY=JobSoftDeleteRetentionPolicy.DAYS_30.value)
    def test_days_30_policy(self):
        self.assertEqual(
            get_job_soft_delete_retention_days(),
            JobSoftDeleteRetentionPolicy.DAYS_30.resolve_retention_days(),
        )
        self.assertTrue(is_retention_enabled())

    @override_settings(JOB_SOFT_DELETE_RETENTION_POLICY=JobSoftDeleteRetentionPolicy.DAYS_60.value)
    def test_days_60_policy(self):
        self.assertEqual(
            get_job_soft_delete_retention_days(),
            JobSoftDeleteRetentionPolicy.DAYS_60.resolve_retention_days(),
        )
        self.assertTrue(is_retention_enabled())

    @override_settings(JOB_SOFT_DELETE_RETENTION_POLICY=JobSoftDeleteRetentionPolicy.DAYS_90.value)
    def test_days_90_policy(self):
        self.assertEqual(
            get_job_soft_delete_retention_days(),
            JobSoftDeleteRetentionPolicy.DAYS_90.resolve_retention_days(),
        )
        self.assertTrue(is_retention_enabled())

    @override_settings(
        JOB_SOFT_DELETE_RETENTION_POLICY=JobSoftDeleteRetentionPolicy.CUSTOM.value,
        JOB_SOFT_DELETE_RETENTION_DAYS=45,
    )
    def test_custom_policy_uses_setting(self):
        self.assertIs(
            JobSoftDeleteRetentionPolicy.from_settings(),
            JobSoftDeleteRetentionPolicy.CUSTOM,
        )
        self.assertEqual(get_job_soft_delete_retention_days(), 45)
        self.assertTrue(is_retention_enabled())

    @override_settings(
        JOB_SOFT_DELETE_RETENTION_POLICY=JobSoftDeleteRetentionPolicy.CUSTOM.value,
        JOB_SOFT_DELETE_RETENTION_DAYS="not-a-number",
    )
    def test_invalid_custom_days_returns_none(self):
        with self.assertLogs("apps.jobs.constants.retention", level="WARNING") as logs:
            self.assertIsNone(get_job_soft_delete_retention_days())
        self.assertFalse(is_retention_enabled())
        self.assertTrue(any("Invalid JOB_SOFT_DELETE_RETENTION_DAYS" in msg for msg in logs.output))

    @override_settings(
        JOB_SOFT_DELETE_RETENTION_POLICY=JobSoftDeleteRetentionPolicy.CUSTOM.value,
        JOB_SOFT_DELETE_RETENTION_DAYS=0,
    )
    def test_zero_custom_days_returns_none(self):
        with self.assertLogs("apps.jobs.constants.retention", level="WARNING"):
            self.assertIsNone(get_job_soft_delete_retention_days())
        self.assertFalse(is_retention_enabled())

    @override_settings(JOB_SOFT_DELETE_RETENTION_POLICY=JobSoftDeleteRetentionPolicy.NEVER.value)
    def test_purge_command_skips_when_never(self):
        out = StringIO()
        call_command("purge_expired_deleted_jobs", stdout=out)
        self.assertIn("Nothing purged", out.getvalue())
        self.assertIn("NEVER", out.getvalue())

    @override_settings(JOB_SOFT_DELETE_RETENTION_POLICY=JobSoftDeleteRetentionPolicy.DAYS_30.value)
    def test_purge_command_is_disabled_by_preservation_policy(self):
        out = StringIO()
        call_command("purge_expired_deleted_jobs", stdout=out)
        self.assertIn("disabled by preservation policy", out.getvalue())
        self.assertIn("Nothing purged", out.getvalue())

    def test_policy_enum_values(self):
        self.assertEqual(JobSoftDeleteRetentionPolicy.DAYS_30.value, "30_days")
        self.assertEqual(JobSoftDeleteRetentionPolicy.default(), JobSoftDeleteRetentionPolicy.NEVER)


@override_settings(
    USE_S3=False,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=tempfile.mkdtemp(prefix="job-purge-custom-test-media-"),
    JOB_SOFT_DELETE_RETENTION_POLICY=JobSoftDeleteRetentionPolicy.CUSTOM.value,
    JOB_SOFT_DELETE_RETENTION_DAYS=30,
)
class JobRetentionPurgeCustomPolicyTests(APITestCase):
    """CUSTOM policy no longer purges jobs; expired rows remain soft-deleted."""

    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="purge-custom-jobs@example.com",
            password="testpass123",
        )
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Purge",
            last_name="Custom",
            email="purge-custom@example.com",
            company_name="Purge Custom Co",
        )
        self.job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=1,
            industry_designation="Custom Purge Role",
        )
        self.job.jd_description.save(
            "custom-purge.pdf",
            ContentFile(b"%PDF-1.4\n"),
            save=True,
        )
        self.jd_path = self.job.jd_description.name

    def test_custom_policy_purge_retains_expired_job_file(self):
        from apps.jobs.services.job_service import delete_job, purge_expired_soft_deleted_jobs

        delete_job(instance=self.job, user=self.user)
        JobDescription.all_objects.filter(pk=self.job.pk).update(
            deleted_at=timezone.now() - timedelta(days=31),
        )

        storage = self.job.jd_description.storage
        self.assertTrue(storage.exists(self.jd_path))

        with mock.patch.object(storage, "delete") as delete:
            with self.captureOnCommitCallbacks(execute=True):
                purged = purge_expired_soft_deleted_jobs()
        self.assertEqual(purged, 0)
        self.assertTrue(JobDescription.all_objects.filter(pk=self.job.pk).exists())
        self.assertTrue(storage.exists(self.jd_path))
        delete.assert_not_called()

    def test_custom_policy_purge_keeps_shared_jd_object_for_other_job(self):
        from apps.jobs.services.job_service import delete_job, purge_expired_soft_deleted_jobs

        shared_path = self.job.jd_description.storage.save(
            "jd_descriptions/shared-legacy.txt",
            ContentFile(b"shared legacy jd"),
        )
        self.job.jd_description.name = shared_path
        self.job.save(update_fields=["jd_description", "updated_at"])

        other_job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=2,
            industry_designation="Shared Survivor",
        )
        other_job.jd_description.name = shared_path
        other_job.save(update_fields=["jd_description", "updated_at"])

        delete_job(instance=self.job, user=self.user)
        JobDescription.all_objects.filter(pk=self.job.pk).update(
            deleted_at=timezone.now() - timedelta(days=31),
        )

        storage = self.job.jd_description.storage
        self.assertTrue(storage.exists(shared_path))

        with mock.patch.object(storage, "delete") as delete:
            with self.captureOnCommitCallbacks(execute=True):
                purged = purge_expired_soft_deleted_jobs()
        self.assertEqual(purged, 0)
        self.assertTrue(JobDescription.all_objects.filter(pk=self.job.pk).exists())
        self.assertTrue(storage.exists(shared_path))
        self.assertTrue(JobDescription.objects.filter(pk=other_job.pk).exists())
        delete.assert_not_called()
