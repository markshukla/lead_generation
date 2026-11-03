from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase

from apps.candidates.models import Candidate
from apps.companies.choices import PermissionCodename
from apps.companies.models import Company, CompanyMember, Permission, Role


User = get_user_model()


class CandidateRoleMatrixApiTests(APITestCase):
    def setUp(self):
        self.admin_user = User.objects.create_user(email="candidate-admin@example.com", password="password")
        self.recruiter_user = User.objects.create_user(email="candidate-recruiter@example.com", password="password")
        self.teammate = User.objects.create_user(email="candidate-teammate@example.com", password="password")
        self.company = Company.objects.create(name="Candidate Matrix Co", created_by=self.admin_user)

        self.admin_role = Role.objects.create(name="Admin", company=self.company, is_editable=False)
        self.recruiter_role = Role.objects.create(name="Recruiter", company=self.company, is_editable=False)

        for code, name in (
            (PermissionCodename.CANDIDATE_READ, "View Candidates"),
            (PermissionCodename.CANDIDATE_DELETE, "Delete Candidates"),
        ):
            Permission.objects.get_or_create(code=code, defaults={"name": name})

        self.admin_role.permissions.add(
            *Permission.objects.filter(
                code__in=[PermissionCodename.CANDIDATE_READ, PermissionCodename.CANDIDATE_DELETE]
            )
        )
        self.recruiter_role.permissions.add(
            Permission.objects.get(code=PermissionCodename.CANDIDATE_READ)
        )

        CompanyMember.objects.create(company=self.company, user=self.admin_user, role=self.admin_role, is_active=True)
        CompanyMember.objects.create(
            company=self.company,
            user=self.recruiter_user,
            role=self.recruiter_role,
            is_active=True,
        )
        CompanyMember.objects.create(company=self.company, user=self.teammate, role=self.recruiter_role, is_active=True)

        self.candidate = Candidate.objects.create(
            full_name="Scoped Candidate",
            primary_email="scoped-candidate@example.com",
            user=self.teammate,
        )
        self.list_url = "/candidates/candidates/"
        self.detail_url = f"{self.list_url}{self.candidate.pk}/"
        self.company_header = {"HTTP_X_COMPANY_ID": str(self.company.pk)}

    def test_candidate_list_requires_company_context(self):
        self.client.force_authenticate(self.recruiter_user)
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_recruiter_can_list_company_candidates(self):
        self.client.force_authenticate(self.recruiter_user)
        response = self.client.get(self.list_url, **self.company_header)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in response.data["data"]["results"]}
        self.assertIn(self.candidate.pk, ids)

    def test_recruiter_cannot_delete_candidate(self):
        self.client.force_authenticate(self.recruiter_user)
        response = self.client.delete(self.detail_url, **self.company_header)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.candidate.refresh_from_db()
        self.assertTrue(self.candidate.is_active)

    def test_admin_can_delete_candidate(self):
        self.client.force_authenticate(self.admin_user)
        response = self.client.delete(self.detail_url, **self.company_header)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.candidate.refresh_from_db()
        self.assertFalse(self.candidate.is_active)
