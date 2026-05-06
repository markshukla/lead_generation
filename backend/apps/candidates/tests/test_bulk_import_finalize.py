"""API tests for bulk import draft rows + resume-bulk-upload completion (bulk_import_state)."""

from django.contrib.auth import get_user_model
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
