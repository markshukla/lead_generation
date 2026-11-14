"""PATCH /candidates/candidates/<id>/ resume upload and storage error handling."""

import tempfile
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from apps.candidates.models import Candidate
from core.storage_errors import STORAGE_CONFIGURATION_DEFAULT_MESSAGE


def _client_error(code: str):
    from botocore.exceptions import ClientError

    return ClientError(
        {"Error": {"Code": code, "Message": "test"}},
        "PutObject",
    )


class CandidateUpdateStorageTests(APITestCase):
    def setUp(self):
        user = get_user_model().objects.create_user(
            email="storage@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=user)
        self.candidate = Candidate.objects.create(
            full_name="Original Name",
            primary_email="storage.candidate@example.com",
            source="manual",
            status="new",
        )

    def test_patch_candidate_with_resume_success(self):
        uploaded = SimpleUploadedFile(
            "resume.pdf",
            b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF",
            content_type="application/pdf",
        )
        response = self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {"resume": uploaded},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["success"])

        self.candidate.refresh_from_db()
        self.assertTrue(self.candidate.resume)
        self.assertIn("resume", self.candidate.resume.name)

    def test_patch_candidate_resume_s3_failure_returns_503(self):
        uploaded = SimpleUploadedFile(
            "resume.pdf",
            b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF",
            content_type="application/pdf",
        )
        with mock.patch.object(
            default_storage,
            "save",
            side_effect=_client_error("NotSignedUp"),
        ):
            response = self.client.patch(
                f"/candidates/candidates/{self.candidate.pk}/",
                {
                    "full_name": "Should Not Persist",
                    "resume": uploaded,
                },
                format="multipart",
            )

        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertFalse(response.data["success"])
        self.assertEqual(response.data["error"]["code"], "S3_CONFIGURATION_ERROR")
        self.assertEqual(response.data["error"]["message"], STORAGE_CONFIGURATION_DEFAULT_MESSAGE)

        self.candidate.refresh_from_db()
        self.assertEqual(self.candidate.full_name, "Original Name")
        self.assertFalse(self.candidate.resume)

    def test_patch_candidate_without_changing_resume(self):
        response = self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {"full_name": "Updated Name Only"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["success"])

        self.candidate.refresh_from_db()
        self.assertEqual(self.candidate.full_name, "Updated Name Only")
        self.assertFalse(self.candidate.resume)


@override_settings(
    USE_S3=False,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=tempfile.mkdtemp(prefix="candidate-update-storage-test-media-"),
)
class CandidateUpdateFileRetentionTests(APITestCase):
    def setUp(self):
        user = get_user_model().objects.create_user(
            email="candidate-retention@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=user)
        self.candidate = Candidate.objects.create(
            full_name="Retention Candidate",
            primary_email="candidate.retention@example.com",
            source="manual",
            status="new",
        )
        self.candidate.resume.save(
            "original.pdf",
            SimpleUploadedFile(
                "original.pdf",
                b"%PDF-1.4\noriginal\n",
                content_type="application/pdf",
            ),
            save=True,
        )
        self.original_path = self.candidate.resume.name
        self.storage = self.candidate.resume.storage

    def test_patch_candidate_replacing_resume_retains_old_file_and_skips_storage_delete(self):
        with mock.patch.object(self.storage, "delete") as delete:
            response = self.client.patch(
                f"/candidates/candidates/{self.candidate.pk}/",
                {
                    "resume": SimpleUploadedFile(
                        "updated.pdf",
                        b"%PDF-1.4\nupdated\n",
                        content_type="application/pdf",
                    )
                },
                format="multipart",
            )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.candidate.refresh_from_db()
        self.assertNotEqual(self.candidate.resume.name, self.original_path)
        self.assertTrue(self.storage.exists(self.original_path))
        self.assertTrue(self.storage.exists(self.candidate.resume.name))
        delete.assert_not_called()

    def test_patch_candidate_clearing_resume_retains_old_file_and_skips_storage_delete(self):
        with mock.patch.object(self.storage, "delete") as delete:
            response = self.client.patch(
                f"/candidates/candidates/{self.candidate.pk}/",
                {"resume": None},
                format="json",
            )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.candidate.refresh_from_db()
        self.assertFalse(self.candidate.resume)
        self.assertTrue(self.storage.exists(self.original_path))
        delete.assert_not_called()

    def test_delete_candidate_retains_resume_and_skips_storage_delete(self):
        with mock.patch.object(self.storage, "delete") as delete:
            response = self.client.delete(f"/candidates/candidates/{self.candidate.pk}/")
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertTrue(self.storage.exists(self.original_path))
        delete.assert_not_called()
