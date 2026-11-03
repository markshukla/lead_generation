"""Activity timestamps and company-grouped jobs list."""

from django.contrib.auth import get_user_model
from django.utils import timezone
from datetime import timedelta
from rest_framework import status
from rest_framework.test import APITestCase

from apps.candidates.choices import CandidateJobStage, CandidateStatus
from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.jobs.models import JobDescription
from apps.leads.models import Lead
from apps.companies.models import Company, CompanyMember, Role


class JobActivitySortingTests(APITestCase):
    def setUp(self):
        user = get_user_model().objects.create_user(
            email="activity-sort@example.com",
            password="testpass123",
        )
        self.user = user
        self.company = Company.objects.create(name="Activity Sort Co", created_by=user)
        role = Role.objects.create(name="Recruiter", is_editable=False)
        CompanyMember.objects.create(company=self.company, user=user, role=role, is_active=True)
        self.client.force_authenticate(user=user)
        self.lead_a = Lead.objects.create(
            owner=user,
            first_name="A",
            last_name="Contact",
            email="a@tada.example",
            company_name="TADA",
        )
        self.lead_b = Lead.objects.create(
            owner=user,
            first_name="B",
            last_name="Contact",
            email="b@other.example",
            company_name="Other Co",
        )
        old = timezone.now() - timedelta(days=30)
        self.job_android = JobDescription.objects.create(
            lead=self.lead_a,
            industry_designation="Android Developer",
        )
        JobDescription.objects.filter(pk=self.job_android.pk).update(
            last_activity_at=old,
            updated_at=old,
        )
        self.job_android.refresh_from_db()

        self.job_backend = JobDescription.objects.create(
            lead=self.lead_b,
            industry_designation="Backend Developer",
        )
        mid = timezone.now() - timedelta(days=1)
        JobDescription.objects.filter(pk=self.job_backend.pk).update(
            last_activity_at=mid,
            updated_at=mid,
        )
        self.job_backend.refresh_from_db()

        self.candidate = Candidate.objects.create(
            user=user,
            full_name="Pipeline Cand",
            primary_email="pipe@example.com",
            status=CandidateStatus.SHORTLISTED,
        )
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job_android,
            lead=self.lead_a,
            stage=CandidateJobStage.SHORTLISTED,
        )

    def test_pipeline_job_id_bump_moves_job_first_in_flat_list(self):
        response = self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {"phone": "+91 99999 00001", "pipeline_job_id": self.job_android.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.job_android.refresh_from_db()
        self.job_backend.refresh_from_db()
        self.assertGreater(self.job_android.last_activity_at, self.job_backend.last_activity_at)

        list_resp = self.client.get(
            "/jobs/job-descriptions/",
            {"ordering": "-last_activity_at", "size": 25},
        )
        self.assertEqual(list_resp.status_code, status.HTTP_200_OK)
        ids = [row["id"] for row in list_resp.data["data"]["results"]]
        self.assertEqual(ids[0], self.job_android.pk)

    def test_company_grouped_list_includes_all_company_jobs_and_sorts_companies(self):
        response = self.client.get(
            "/jobs/job-descriptions/",
            {"list_group_by": "company", "size": 25},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        results = response.data["data"]["results"]
        self.assertTrue(results)
        tada = next(g for g in results if g["company_name"] == "TADA")
        self.assertEqual(tada["job_count"], 1)
        self.assertEqual(tada["jobs"][0]["id"], self.job_android.pk)

        self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {"phone": "+91 99999 00002", "pipeline_job_id": self.job_android.pk},
            format="json",
        )
        response2 = self.client.get(
            "/jobs/job-descriptions/",
            {"list_group_by": "company", "size": 25},
        )
        results2 = response2.data["data"]["results"]
        self.assertEqual(results2[0]["company_name"], "TADA")

    def test_pipeline_job_id_rejects_inaccessible_job(self):
        outsider = get_user_model().objects.create_user(
            email="outsider-activity@example.com",
            password="testpass123",
        )
        other_lead = Lead.objects.create(
            owner=outsider,
            first_name="X",
            last_name="Y",
            email="x@secret.example",
            company_name="Secret Co",
        )
        secret_job = JobDescription.objects.create(
            lead=other_lead,
            industry_designation="Secret Role",
        )
        secret_before = secret_job.last_activity_at
        response = self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {"phone": "+91 99999 99999", "pipeline_job_id": secret_job.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        secret_job.refresh_from_db()
        self.assertEqual(secret_job.last_activity_at, secret_before)

    def test_pipeline_job_id_unlinked_visible_job_still_bumps_activity(self):
        before = self.job_backend.last_activity_at
        response = self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {"phone": "+91 88888 00001", "pipeline_job_id": self.job_backend.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.job_backend.refresh_from_db()
        self.assertGreater(self.job_backend.last_activity_at, before)

    def test_unrelated_company_not_moved_on_other_job_activity(self):
        before = self.job_backend.last_activity_at
        self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {"phone": "+91 99999 00003", "pipeline_job_id": self.job_android.pk},
            format="json",
        )
        self.job_backend.refresh_from_db()
        self.assertEqual(self.job_backend.last_activity_at, before)

    def test_pipeline_job_id_rejects_withdrawn_link(self):
        link = CandidateJobCorelation.objects.get(
            candidate=self.candidate,
            job_description=self.job_android,
        )
        link.stage = CandidateJobStage.WITHDRAWN
        link.save(update_fields=["stage", "updated_at"])
        before = self.job_android.last_activity_at
        response = self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {"phone": "+91 77777 00001", "pipeline_job_id": self.job_android.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.job_android.refresh_from_db()
        self.assertGreater(self.job_android.last_activity_at, before)

    def test_global_candidate_edit_without_pipeline_does_not_bump_jobs(self):
        android_before = self.job_android.last_activity_at
        backend_before = self.job_backend.last_activity_at
        response = self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {"phone": "+91 66666 00001"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.job_android.refresh_from_db()
        self.job_backend.refresh_from_db()
        self.assertEqual(self.job_android.last_activity_at, android_before)
        self.assertEqual(self.job_backend.last_activity_at, backend_before)


    def test_outsider_cannot_bump_foreign_job_via_pipeline_job_id(self):
        outsider = get_user_model().objects.create_user(
            email="outsider-patch@example.com",
            password="testpass123",
        )
        other_lead = Lead.objects.create(
            owner=outsider,
            first_name="Foreign",
            last_name="Owner",
            email="foreign@example.com",
            company_name="Foreign Co",
        )
        foreign_job = JobDescription.objects.create(
            lead=other_lead,
            industry_designation="Foreign Role",
        )
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=foreign_job,
            lead=other_lead,
            stage=CandidateJobStage.SHORTLISTED,
        )
        foreign_before = foreign_job.last_activity_at
        self.client.force_authenticate(user=outsider)
        response = self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {"phone": "+91 55555 00001", "pipeline_job_id": foreign_job.pk},
            format="json",
        )
        self.assertIn(
            response.status_code,
            (status.HTTP_400_BAD_REQUEST, status.HTTP_404_NOT_FOUND, status.HTTP_403_FORBIDDEN),
        )
        foreign_job.refresh_from_db()
        self.assertEqual(foreign_job.last_activity_at, foreign_before)

class JobDualTimestampTests(APITestCase):
    """Safeguard A: metadata vs recruitment timestamps."""

    def setUp(self):
        user = get_user_model().objects.create_user(
            email="dual-ts@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=user)
        self.lead = Lead.objects.create(
            owner=user,
            first_name="Dual",
            last_name="TS",
            email="dual@example.com",
            company_name="Dual Co",
        )
        self.job = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Dual Role",
            owner=user,
        )
        old = timezone.now() - timedelta(days=10)
        JobDescription.objects.filter(pk=self.job.pk).update(
            updated_at=old,
            last_activity_at=old,
        )
        self.job.refresh_from_db()

    def test_job_metadata_edit_bumps_last_activity(self):
        activity_before = self.job.last_activity_at
        updated_before = self.job.updated_at
        response = self.client.patch(
            f"/jobs/job-descriptions/{self.job.pk}/",
            {"client_job_designation": "Renamed Role"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.job.refresh_from_db()
        self.assertGreater(self.job.updated_at, updated_before)
        self.assertGreater(self.job.last_activity_at, activity_before)

    def test_job_metadata_noop_patch_does_not_bump_last_activity(self):
        activity_before = self.job.last_activity_at
        designation = self.job.client_job_designation or ""
        response = self.client.patch(
            f"/jobs/job-descriptions/{self.job.pk}/",
            {"client_job_designation": designation},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.job.refresh_from_db()
        self.assertEqual(self.job.last_activity_at, activity_before)

    def test_flat_list_without_group_by_unchanged_shape(self):
        response = self.client.get("/jobs/job-descriptions/", {"page": 1, "size": 5})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.data["data"]
        self.assertIn("results", data)
        self.assertIn("count", data)
        row = next(r for r in data["results"] if r["id"] == self.job.pk)
        self.assertIn("updated_at", row)
        self.assertIn("last_activity_at", row)
        self.assertNotIn("jobs", row)


class CandidateOnHoldStatusTests(APITestCase):
    def setUp(self):
        user = get_user_model().objects.create_user(
            email="onhold@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=user)
        self.candidate = Candidate.objects.create(
            user=user,
            full_name="Hold Cand",
            primary_email="hold@example.com",
            status=CandidateStatus.NEW,
        )

    def test_patch_on_hold_status(self):
        response = self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {"status": CandidateStatus.ON_HOLD},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.candidate.refresh_from_db()
        self.assertEqual(self.candidate.status, CandidateStatus.ON_HOLD)

