"""
End-to-end checks for Candidate ↔ JobDescription linking, replacement semantics,
bulk-import attribution, and best-match list/count alignment.
"""

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase

from apps.candidates.choices import BulkImportState, CandidateJobLinkSource, CandidateJobStage
from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_description_model import CandidateJobDescription
from apps.candidates.services import candidate_service
from apps.jobs.models.job_model import JobDescription
from apps.leads.models.lead_model import Lead


def _active_manual_import_links(candidate_id: int):
    return CandidateJobDescription.objects.filter(
        candidate_id=candidate_id,
        source__in=(CandidateJobLinkSource.MANUAL, CandidateJobLinkSource.IMPORT),
        is_active=True,
    )


class CandidateJobLinkingTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(email="rec@example.com", password="x")
        self.other = User.objects.create_user(email="other@example.com", password="x")
        self.client.force_authenticate(self.user)

        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Ali",
            last_name="Corp",
            email="ali.corp@test.example",
            company_name="Acme",
        )
        self.lead_foreign = Lead.objects.create(
            owner=self.other,
            first_name="X",
            last_name="Y",
            email="yz.foreign@test.example",
            company_name="OtherCo",
        )
        self.job_a = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Rust Engineer",
            experience_min=None,
            experience_max=None,
        )
        self.job_b = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Go Engineer",
            experience_min=None,
            experience_max=None,
        )
        self.job_foreign = JobDescription.objects.create(
            lead=self.lead_foreign,
            industry_designation="Secret Role",
            experience_min=None,
            experience_max=None,
        )

    def test_create_candidate_with_job_creates_single_active_row(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Ada",
                "primary_email": "ada@example.com",
                "job_description_id": self.job_a.pk,
            },
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        cid = r.data["data"]["id"]

        qs = CandidateJobDescription.objects.filter(
            candidate_id=cid,
            job_description_id=self.job_a.pk,
            is_active=True,
        )
        self.assertEqual(qs.count(), 1)

        # Second applicant can reuse the same job posting.
        r2 = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Bob",
                "primary_email": "bob@example.com",
                "job_description_id": self.job_a.pk,
            },
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_201_CREATED, r2.data)

    def test_re_save_same_job_no_duplicate_active_rows(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Eve",
                "primary_email": "eve@example.com",
                "job_description_id": self.job_a.pk,
            },
            format="json",
        )
        cid = r.data["data"]["id"]

        r2 = self.client.patch(
            f"/candidates/candidates/{cid}/",
            {
                "full_name": "Eve Updated",
                "job_description_id": self.job_a.pk,
            },
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_200_OK, r2.data)
        rows = CandidateJobDescription.objects.filter(
            candidate_id=cid,
            job_description_id=self.job_a.pk,
            is_active=True,
        )
        self.assertEqual(rows.count(), 1)

    def test_switch_manual_job_soft_deletes_previous_recruiter_link(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Ian",
                "primary_email": "ian@example.com",
                "job_description_id": self.job_a.pk,
            },
            format="json",
        )
        cid = r.data["data"]["id"]

        r2 = self.client.patch(
            f"/candidates/candidates/{cid}/",
            {
                "job_description_id": self.job_b.pk,
            },
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_200_OK, r2.data)

        self.assertFalse(
            CandidateJobDescription.objects.filter(
                candidate_id=cid,
                job_description_id=self.job_a.pk,
                is_active=True,
            ).exists()
        )
        self.assertTrue(
            CandidateJobDescription.objects.filter(
                candidate_id=cid,
                job_description_id=self.job_b.pk,
                is_active=True,
            ).exists()
        )
        self.assertEqual(_active_manual_import_links(cid).count(), 1)

    def test_foreign_job_blocked_by_serializer_and_service(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "No",
                "primary_email": "no@example.com",
                "job_description_id": self.job_foreign.pk,
            },
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST, r.data)

        cand = Candidate.objects.create(user=self.user, full_name="Solo", primary_email="solo@example.com")
        linked = candidate_service.link_candidate_to_job_description(
            user=self.user,
            candidate=cand,
            job_description_id=self.job_foreign.pk,
            company_id=None,
        )
        self.assertIsNone(linked)

    def test_bulk_draft_sets_import_source(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Bulkie",
                "primary_email": "bulkie@example.com",
                "bulk_import_state": BulkImportState.DRAFT,
                "job_description_id": self.job_a.pk,
            },
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        cid = r.data["data"]["id"]
        row = CandidateJobDescription.objects.get(candidate_id=cid, job_description_id=self.job_a.pk)
        self.assertEqual(row.source, CandidateJobLinkSource.IMPORT)

    def test_best_match_counts_matches_list_when_only_linked_no_rules(self):
        """Job titles may be absent so rule params empty; counts still mirror list."""
        job_empty = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="",
            client_job_designation="",
            experience_min=None,
            experience_max=None,
        )

        rr = self.client.post(
            "/candidates/candidates/",
            {"full_name": "Link-only", "primary_email": "linkonly@example.com", "job_description_id": job_empty.pk},
            format="json",
        )
        self.assertEqual(rr.status_code, status.HTTP_201_CREATED, rr.data)

        gl = self.client.get(
            "/candidates/candidates/",
            {"best_match_job": str(job_empty.pk)},
            format="json",
        )
        self.assertEqual(gl.status_code, status.HTTP_200_OK, gl.data)
        envelope = gl.data["data"]
        list_count = envelope.get("count", len(envelope.get("results", [])))

        gc = self.client.post("/jobs/job-descriptions/best-match-counts/", {"job_ids": [job_empty.pk]}, format="json")
        self.assertEqual(gc.status_code, status.HTTP_200_OK, gc.data)
        n = gc.data["data"]["counts"][str(job_empty.pk)]
        self.assertEqual(n, list_count)

    def test_automated_link_preserved_when_recruiter_picks_manual_job(self):
        cand = Candidate.objects.create(user=self.user, full_name="Mix", primary_email="mix@example.com")
        CandidateJobDescription.objects.create(
            candidate=cand,
            job_description=self.job_a,
            lead=self.lead,
            stage=CandidateJobStage.MATCHED,
            source=CandidateJobLinkSource.BEST_MATCH,
        )
        rx = candidate_service.link_candidate_to_job_description(
            user=self.user,
            candidate=cand,
            job_description_id=self.job_b.pk,
            link_source=CandidateJobLinkSource.MANUAL,
        )
        self.assertIsNotNone(rx)

        automated = CandidateJobDescription.objects.filter(
            candidate=cand,
            job_description=self.job_a,
            source=CandidateJobLinkSource.BEST_MATCH,
            is_active=True,
        )
        self.assertTrue(automated.exists())

