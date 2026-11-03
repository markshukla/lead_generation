"""
Cross-client isolation when one candidate is linked to jobs for ABC and XYZ.

External user A (ABC only) must not see XYZ job links, interviews, or exports
that imply XYZ relationships. User C (both clients) sees authorized data from both.
"""

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.candidates import selectors as candidate_selectors
from apps.candidates.services.candidate_service import export_candidates_csv
from apps.companies.authorization_service import authorize
from apps.companies.choices import PermissionCodename
from apps.companies.choices_account import UserAccountKind
from apps.companies.models import ClientOrganization, ClientUserAssignment, Company, Role
from apps.interviews.models import InterviewQnA
from apps.jobs.models import JobDescription
from apps.leads.models import Lead

User = get_user_model()


def _ensure_roles():
    call_command("populate_permissions", verbosity=0)


class CrossClientABCXYZFixture:
    """Shared ABC / XYZ clients, shared candidate C1, and external users A/B/C."""

    @classmethod
    def build(cls):
        _ensure_roles()
        company = Company.objects.create(name="Cross-Client Tenant")
        org_abc = ClientOrganization.objects.create(company=company, name="ABC Corp", slug="abc-corp")
        org_xyz = ClientOrganization.objects.create(company=company, name="XYZ Corp", slug="xyz-corp")

        owner = User.objects.create_user(email="abcxyz-owner@crm.com", password="password")
        owner.internal_role = Role.objects.get(name="Admin", company__isnull=True)
        owner.save(update_fields=["internal_role"])

        coord_abc = User.objects.create_user(
            email="coord-abc@crm.com", password="password", first_name="ABC", last_name="Coord"
        )
        coord_xyz = User.objects.create_user(
            email="coord-xyz@crm.com", password="password", first_name="XYZ", last_name="Coord"
        )

        lead_abc = Lead.objects.create(
            owner=owner,
            first_name="ABC",
            last_name="Lead",
            email="abc-lead@example.com",
            company_name="ABC Corp",
            client_organization=org_abc,
        )
        lead_xyz = Lead.objects.create(
            owner=owner,
            first_name="XYZ",
            last_name="Lead",
            email="xyz-lead@example.com",
            company_name="XYZ Corp",
            client_organization=org_xyz,
        )
        job_abc = JobDescription.objects.create(
            lead=lead_abc,
            owner=owner,
            client_job_designation="ABC Role",
            job_location="Remote",
        )
        job_xyz = JobDescription.objects.create(
            lead=lead_xyz,
            owner=owner,
            client_job_designation="XYZ Role",
            job_location="Remote",
        )

        c1 = Candidate.objects.create(full_name="Candidate C1", primary_email="c1@shared.example.com")
        c_xyz_only = Candidate.objects.create(
            full_name="XYZ Only Candidate", primary_email="xyz-only@example.com"
        )

        CandidateJobCorelation.objects.create(
            candidate=c1,
            job_description=job_abc,
            lead=lead_abc,
            candidate_coordinator=coord_abc,
        )
        CandidateJobCorelation.objects.create(
            candidate=c1,
            job_description=job_xyz,
            lead=lead_xyz,
            candidate_coordinator=coord_xyz,
        )
        CandidateJobCorelation.objects.create(
            candidate=c_xyz_only,
            job_description=job_xyz,
            lead=lead_xyz,
        )

        interview_abc = InterviewQnA.objects.create(candidate=c1, job=job_abc, lead=lead_abc)
        interview_xyz = InterviewQnA.objects.create(candidate=c1, job=job_xyz, lead=lead_xyz)
        interview_xyz_only = InterviewQnA.objects.create(
            candidate=c_xyz_only, job=job_xyz, lead=lead_xyz
        )

        external_role = Role.objects.get(name="External Client", company__isnull=True)

        user_a = User.objects.create_user(
            email="user-a@abc.com",
            password="password",
            account_kind=UserAccountKind.EXTERNAL_CLIENT,
            external_role=external_role,
        )
        ClientUserAssignment.objects.create(user=user_a, client_organization=org_abc)

        user_b = User.objects.create_user(
            email="user-b@xyz.com",
            password="password",
            account_kind=UserAccountKind.EXTERNAL_CLIENT,
            external_role=external_role,
        )
        ClientUserAssignment.objects.create(user=user_b, client_organization=org_xyz)

        user_c = User.objects.create_user(
            email="user-c@both.com",
            password="password",
            account_kind=UserAccountKind.EXTERNAL_CLIENT,
            external_role=external_role,
        )
        ClientUserAssignment.objects.create(user=user_c, client_organization=org_abc)
        ClientUserAssignment.objects.create(user=user_c, client_organization=org_xyz)

        return cls(
            org_abc=org_abc,
            org_xyz=org_xyz,
            owner=owner,
            lead_abc=lead_abc,
            lead_xyz=lead_xyz,
            job_abc=job_abc,
            job_xyz=job_xyz,
            c1=c1,
            c_xyz_only=c_xyz_only,
            interview_abc=interview_abc,
            interview_xyz=interview_xyz,
            interview_xyz_only=interview_xyz_only,
            user_a=user_a,
            user_b=user_b,
            user_c=user_c,
            coord_abc=coord_abc,
            coord_xyz=coord_xyz,
        )

    def __init__(self, **kwargs):
        for key, value in kwargs.items():
            setattr(self, key, value)


class CrossClientCandidateAccessTests(TestCase):
    def setUp(self):
        self.fx = CrossClientABCXYZFixture.build()
        self.client = APIClient()

    def _payload(self, response):
        return response.data.get("data") or response.data

    def test_user_a_sees_c1_but_not_xyz_only_candidate(self):
        self.client.force_authenticate(user=self.fx.user_a)
        response = self.client.get("/candidates/candidates/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = self._payload(response)
        results = data if isinstance(data, list) else data.get("results", [])
        ids = {row["id"] for row in results}
        self.assertIn(self.fx.c1.id, ids)
        self.assertNotIn(self.fx.c_xyz_only.id, ids)

    def test_user_b_sees_c1_but_not_xyz_only_via_wrong_client_filter(self):
        self.client.force_authenticate(user=self.fx.user_b)
        response = self.client.get("/candidates/candidates/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = self._payload(response)
        results = data if isinstance(data, list) else data.get("results", [])
        ids = {row["id"] for row in results}
        self.assertIn(self.fx.c1.id, ids)
        self.assertIn(self.fx.c_xyz_only.id, ids)

    def test_user_a_candidate_detail_excludes_xyz_job_links(self):
        self.client.force_authenticate(user=self.fx.user_a)
        response = self.client.get(f"/candidates/candidates/{self.fx.c1.id}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        links = self._payload(response).get("linked_job_postings") or []
        job_ids = {row["job_description_id"] for row in links}
        self.assertEqual(job_ids, {self.fx.job_abc.id})
        for row in links:
            self.assertNotIn("XYZ", (row.get("client_company_name") or row.get("company_name") or ""))

    def test_user_b_candidate_detail_excludes_abc_job_links(self):
        self.client.force_authenticate(user=self.fx.user_b)
        response = self.client.get(f"/candidates/candidates/{self.fx.c1.id}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        links = self._payload(response).get("linked_job_postings") or []
        job_ids = {row["job_description_id"] for row in links}
        self.assertEqual(job_ids, {self.fx.job_xyz.id})

    def test_user_c_candidate_detail_includes_both_job_links(self):
        self.client.force_authenticate(user=self.fx.user_c)
        response = self.client.get(f"/candidates/candidates/{self.fx.c1.id}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        links = self._payload(response).get("linked_job_postings") or []
        job_ids = {row["job_description_id"] for row in links}
        self.assertEqual(job_ids, {self.fx.job_abc.id, self.fx.job_xyz.id})

    def test_user_a_cannot_access_xyz_only_candidate_detail(self):
        self.client.force_authenticate(user=self.fx.user_a)
        response = self.client.get(f"/candidates/candidates/{self.fx.c_xyz_only.id}/")
        self.assertIn(response.status_code, (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND))

    def test_user_a_cannot_retrieve_xyz_job(self):
        self.client.force_authenticate(user=self.fx.user_a)
        response = self.client.get(f"/jobs/job-descriptions/{self.fx.job_xyz.id}/")
        self.assertIn(response.status_code, (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND))


class CrossClientInterviewIsolationTests(TestCase):
    def setUp(self):
        self.fx = CrossClientABCXYZFixture.build()
        self.client = APIClient()

    def _interview_ids(self, response):
        data = response.data.get("data") or response.data
        results = data if isinstance(data, list) else data.get("results", [])
        return {row["id"] for row in results}

    def test_user_a_interviews_for_c1_exclude_xyz_session(self):
        self.client.force_authenticate(user=self.fx.user_a)
        response = self.client.get(
            "/interviews/qna/",
            {"candidate": self.fx.c1.id},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = self._interview_ids(response)
        self.assertIn(self.fx.interview_abc.id, ids)
        self.assertNotIn(self.fx.interview_xyz.id, ids)

    def test_user_b_interviews_for_c1_exclude_abc_session(self):
        self.client.force_authenticate(user=self.fx.user_b)
        response = self.client.get(
            "/interviews/qna/",
            {"candidate": self.fx.c1.id},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = self._interview_ids(response)
        self.assertIn(self.fx.interview_xyz.id, ids)
        self.assertNotIn(self.fx.interview_abc.id, ids)

    def test_user_a_cannot_retrieve_xyz_interview_by_id(self):
        self.client.force_authenticate(user=self.fx.user_a)
        response = self.client.get(f"/interviews/qna/{self.fx.interview_xyz.id}/")
        self.assertIn(response.status_code, (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND))

    def test_user_c_sees_both_interviews_for_shared_candidate(self):
        self.client.force_authenticate(user=self.fx.user_c)
        response = self.client.get(
            "/interviews/qna/",
            {"candidate": self.fx.c1.id},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = self._interview_ids(response)
        self.assertEqual(ids, {self.fx.interview_abc.id, self.fx.interview_xyz.id})


class CrossClientExportAndRegressionTests(TestCase):
    def setUp(self):
        self.fx = CrossClientABCXYZFixture.build()

    def test_csv_export_for_user_a_excludes_xyz_coordinator(self):
        qs = candidate_selectors.get_candidate_list_queryset(user=self.fx.user_a)
        qs = qs.filter(pk=self.fx.c1.pk)
        response = export_candidates_csv(qs, user=self.fx.user_a)
        body = response.content.decode("utf-8")
        self.assertIn("ABC Coord", body)
        self.assertNotIn("XYZ Coord", body)
        self.assertNotIn("coord-xyz@crm.com", body)

    def test_csv_export_for_user_c_includes_both_coordinators(self):
        qs = candidate_selectors.get_candidate_list_queryset(user=self.fx.user_c)
        qs = qs.filter(pk=self.fx.c1.pk)
        response = export_candidates_csv(qs, user=self.fx.user_c)
        body = response.content.decode("utf-8")
        self.assertIn("ABC Coord", body)
        self.assertIn("XYZ Coord", body)

    def test_external_staff_flag_does_not_grant_internal_lead_access(self):
        self.fx.user_a.is_staff = True
        self.fx.user_a.save(update_fields=["is_staff"])
        self.assertFalse(authorize(self.fx.user_a, PermissionCodename.LEAD_DELETE).allowed)
        client = APIClient()
        client.force_authenticate(user=self.fx.user_a)
        response = client.get(f"/leads/{self.fx.lead_xyz.id}/")
        self.assertIn(response.status_code, (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND))
