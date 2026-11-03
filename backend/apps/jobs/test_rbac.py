from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.companies.choices import PermissionCodename
from apps.companies.models import Company, CompanyMember, Permission, Role
from apps.jobs.models import JobDescription
from apps.leads.models import Lead


User = get_user_model()


class JobRBACAccessTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(email="jobs-rbac@example.com", password="password")
        self.owner = User.objects.create_user(email="jobs-owner@example.com", password="password")
        self.company = Company.objects.create(name="Jobs RBAC Co", created_by=self.user)
        self.role = Role.objects.create(name="Recruiter", company=self.company, is_editable=False)
        self.job_read = Permission.objects.create(
            code=PermissionCodename.JOB_READ,
            name="View Jobs",
        )
        self.role.permissions.add(self.job_read)
        CompanyMember.objects.create(company=self.company, user=self.user, role=self.role, is_active=True)
        CompanyMember.objects.create(company=self.company, user=self.owner, role=self.role, is_active=True)

        lead = Lead.objects.create(
            owner=self.owner,
            first_name="Jobs",
            last_name="Owner",
            email="jobs.owner@example.com",
            company_name="Jobs RBAC Co",
        )
        self.job = JobDescription.objects.create(lead=lead, industry_designation="RBAC Job")
        self.url = "/jobs/job-descriptions/"
        self.client.force_authenticate(user=self.user)

    def test_job_list_requires_company_context(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 403)

    def test_job_list_returns_team_jobs_with_permission_and_company_header(self):
        response = self.client.get(self.url, HTTP_X_COMPANY_ID=str(self.company.pk))
        self.assertEqual(response.status_code, 200)
        returned_ids = {row["id"] for row in response.data["data"]["results"]}
        self.assertIn(self.job.pk, returned_ids)

    def test_recruiter_cannot_delete_job_without_delete_permission(self):
        response = self.client.delete(f"{self.url}{self.job.pk}/", HTTP_X_COMPANY_ID=str(self.company.pk))
        self.assertEqual(response.status_code, 403)
        self.assertTrue(JobDescription.objects.filter(pk=self.job.pk, is_active=True).exists())


class JobRBACAdminDeleteTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(email="jobs-admin@example.com", password="password")
        self.owner = User.objects.create_user(email="jobs-admin-owner@example.com", password="password")
        self.company = Company.objects.create(name="Jobs Admin Co", created_by=self.user)
        self.role = Role.objects.create(name="Admin", company=self.company, is_editable=False)
        self.job_read = Permission.objects.create(
            code=PermissionCodename.JOB_READ,
            name="View Jobs",
        )
        self.job_delete = Permission.objects.create(
            code=PermissionCodename.JOB_DELETE,
            name="Delete Jobs",
        )
        self.role.permissions.add(self.job_read, self.job_delete)
        CompanyMember.objects.create(company=self.company, user=self.user, role=self.role, is_active=True)
        CompanyMember.objects.create(company=self.company, user=self.owner, role=self.role, is_active=True)

        lead = Lead.objects.create(
            owner=self.owner,
            first_name="Jobs",
            last_name="Delete",
            email="jobs.delete@example.com",
            company_name="Jobs Admin Co",
        )
        self.job = JobDescription.objects.create(lead=lead, industry_designation="Delete Job")
        self.client.force_authenticate(user=self.user)

    def test_admin_can_delete_job_with_delete_permission(self):
        response = self.client.delete(
            f"/jobs/job-descriptions/{self.job.pk}/",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, 200)
        self.job.refresh_from_db()
        self.assertFalse(self.job.is_active)


class JobRBACStaffScopeTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="jobs-staff@example.com",
            password="password",
            is_staff=True,
        )
        self.teammate = User.objects.create_user(email="jobs-team@example.com", password="password")
        self.outsider = User.objects.create_user(email="jobs-outsider@example.com", password="password")

        self.company = Company.objects.create(name="Jobs Staff Co", created_by=self.user)
        self.foreign_company = Company.objects.create(name="Jobs Foreign Co", created_by=self.outsider)
        self.role = Role.objects.create(name="Recruiter", company=self.company, is_editable=False)
        self.job_read = Permission.objects.create(
            code=PermissionCodename.JOB_READ,
            name="View Jobs",
        )
        self.role.permissions.add(self.job_read)
        CompanyMember.objects.create(company=self.company, user=self.user, role=self.role, is_active=True)
        CompanyMember.objects.create(company=self.company, user=self.teammate, role=self.role, is_active=True)

        team_lead = Lead.objects.create(
            owner=self.teammate,
            first_name="Scoped",
            last_name="Team",
            email="scoped-team@example.com",
            company_name="Jobs Staff Co",
        )
        foreign_lead = Lead.objects.create(
            owner=self.outsider,
            first_name="Foreign",
            last_name="Lead",
            email="scoped-foreign@example.com",
            company_name="Jobs Foreign Co",
        )
        self.team_job = JobDescription.objects.create(lead=team_lead, industry_designation="Scoped Job")
        self.foreign_job = JobDescription.objects.create(lead=foreign_lead, industry_designation="Foreign Job")
        self.url = "/jobs/job-descriptions/"
        self.client.force_authenticate(user=self.user)

    def test_staff_user_with_company_membership_does_not_bypass_company_scope(self):
        response = self.client.get(self.url, HTTP_X_COMPANY_ID=str(self.company.pk))
        self.assertEqual(response.status_code, 200)
        returned_ids = {row["id"] for row in response.data["data"]["results"]}
        self.assertIn(self.team_job.pk, returned_ids)
        self.assertNotIn(self.foreign_job.pk, returned_ids)
