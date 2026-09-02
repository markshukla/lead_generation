"""API tests for bulk import draft rows + resume-bulk-upload completion (bulk_import_state)."""

import io
import zipfile
from datetime import date
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from rest_framework import status
from rest_framework.test import APITestCase

from apps.candidates.choices import BulkImportState
from apps.candidates.models import Candidate


class ResumeBulkUploadApiTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="recruiter@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)

    def test_create_accepts_draft_state(self):
        response = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Draft User",
                "primary_email": "draft.user@example.com",
                "bulk_import_state": "draft",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertTrue(response.data["success"])
        self.assertEqual(response.data["data"]["bulk_import_state"], BulkImportState.DRAFT)

    def test_resume_bulk_upload_marks_drafts_and_is_idempotent(self):
        r1 = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Draft User",
                "primary_email": "draft.user2@example.com",
                "bulk_import_state": "draft",
            },
            format="json",
        )
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED, r1.data)
        cid = r1.data["data"]["id"]

        r2 = self.client.post(
            "/candidates/candidates/resume-bulk-upload/",
            {"candidate_ids": [cid]},
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_200_OK, r2.data)
        self.assertTrue(r2.data["success"])
        self.assertEqual(r2.data["data"]["updated"], 1)

        row = Candidate.objects.get(pk=cid)
        self.assertEqual(row.bulk_import_state, BulkImportState.COMPLETED)

        r3 = self.client.post(
            "/candidates/candidates/resume-bulk-upload/",
            {"candidate_ids": [cid]},
            format="json",
        )
        self.assertEqual(r3.status_code, status.HTTP_200_OK)
        self.assertEqual(r3.data["data"]["updated"], 0)


class ResumeDownloadApiTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(email="resume-download@example.com", password="testpass123")
        self.other_user = User.objects.create_user(email="other-resume@example.com", password="testpass123")
        self.client.force_authenticate(user=self.user)

    def _candidate(self, name: str, email: str, *, user=None, resume_bytes: bytes | None = None) -> Candidate:
        candidate = Candidate.objects.create(
            user=user or self.user,
            full_name=name,
            primary_email=email,
        )
        if resume_bytes is not None:
            candidate.resume.save(f"{name.replace(' ', '_')}.pdf", ContentFile(resume_bytes), save=True)
        return candidate

    @mock.patch("core.download_filenames.timezone.localdate", return_value=date(2026, 9, 1))
    def test_download_resumes_returns_zip_with_selected_resumes(self, _mock_localdate):
        first = self._candidate("Jane Smith", "jane@example.com", resume_bytes=b"%PDF jane")
        second = self._candidate("Alex Ray", "alex@example.com", resume_bytes=b"%PDF alex")

        response = self.client.post(
            "/candidates/candidates/resumes/download/",
            {"candidate_ids": [first.pk, second.pk]},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, getattr(response, "data", None))
        self.assertEqual(response["Content-Type"], "application/zip")
        payload = b"".join(response.streaming_content)
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            names = archive.namelist()
            self.assertIn("2026-09-01-Jane-Smith.pdf", names)
            self.assertIn("2026-09-01-Alex-Ray.pdf", names)
            self.assertEqual(archive.read("2026-09-01-Jane-Smith.pdf"), b"%PDF jane")
            self.assertEqual(archive.read("2026-09-01-Alex-Ray.pdf"), b"%PDF alex")

    @mock.patch("core.download_filenames.timezone.localdate", return_value=date(2026, 9, 1))
    def test_download_resumes_includes_missing_summary_for_candidates_without_resume(self, _mock_localdate):
        with_resume = self._candidate("Has Resume", "has@example.com", resume_bytes=b"%PDF has")
        without_resume = self._candidate("No Resume", "none@example.com")

        response = self.client.post(
            "/candidates/candidates/resumes/download/",
            {"candidate_ids": [with_resume.pk, without_resume.pk]},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, getattr(response, "data", None))
        payload = b"".join(response.streaming_content)
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            self.assertIn("2026-09-01-Has-Resume.pdf", archive.namelist())
            self.assertIn("missing_resumes.txt", archive.namelist())
            self.assertIn("No Resume", archive.read("missing_resumes.txt").decode("utf-8"))

    @mock.patch("core.download_filenames.timezone.localdate", return_value=date(2026, 9, 1))
    def test_download_resumes_deduplicates_duplicate_candidate_names(self, _mock_localdate):
        first = self._candidate("John Doe", "john.one@example.com", resume_bytes=b"%PDF one")
        second = self._candidate("John Doe", "john.two@example.com", resume_bytes=b"%PDF two")

        response = self.client.post(
            "/candidates/candidates/resumes/download/",
            {"candidate_ids": [first.pk, second.pk]},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, getattr(response, "data", None))
        payload = b"".join(response.streaming_content)
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            names = archive.namelist()
            self.assertIn("2026-09-01-John-Doe.pdf", names)
            self.assertIn("2026-09-01-John-Doe-2.pdf", names)

    def test_download_resumes_rejects_empty_selection(self):
        response = self.client.post(
            "/candidates/candidates/resumes/download/",
            {"candidate_ids": []},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_download_resumes_rejects_unauthorized_candidate(self):
        owned = self._candidate("Owned Resume", "owned@example.com", resume_bytes=b"%PDF owned")
        other = self._candidate(
            "Other Resume",
            "other-owned@example.com",
            user=self.other_user,
            resume_bytes=b"%PDF other",
        )

        response = self.client.post(
            "/candidates/candidates/resumes/download/",
            {"candidate_ids": [owned.pk, other.pk]},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
