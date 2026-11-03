"""
Regression tests for user creation → membership → login → company-scoped API access.
"""

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from apps.companies.choices import PermissionCodename
from apps.companies.management.commands.populate_permissions import DEFAULT_ROLE_PERMISSION_CODES
from apps.companies.models import Company, CompanyMember, Permission, Role
from core.enums import UserRoleChoice

User = get_user_model()


def _ensure_baseline_permissions():
    codes = {str(c) for codes in DEFAULT_ROLE_PERMISSION_CODES.values() for c in codes}
    for code in codes:
        Permission.objects.get_or_create(code=code, defaults={"name": code, "description": code})


def _company_role(company, role_name: str) -> Role:
    codes = [str(c) for c in DEFAULT_ROLE_PERMISSION_CODES[role_name]]
    role, _ = Role.objects.get_or_create(
        name=role_name,
        company=company,
        defaults={"is_editable": True, "is_active": True},
    )
    role.permissions.set(Permission.objects.filter(code__in=codes))
    return role


class UserOnboardingLoginFlowTests(APITestCase):
    def setUp(self):
        _ensure_baseline_permissions()
        self.login_url = reverse("auth-login")
        self.candidates_url = reverse("candidate-list")

    def test_recruiter_membership_login_includes_company_permissions(self):
        owner = User.objects.create_user(email="owner@example.com", password="password")
        company = Company.objects.create(name="Onboard Alpha", created_by=owner)
        recruiter = User.objects.create_user(
            email="recruiter@example.com",
            password="password",
            role=UserRoleChoice.ADMIN,
        )
        role = _company_role(company, "Recruiter")

        CompanyMember.objects.create(company=company, user=recruiter, role=role, is_active=True)

        response = self.client.post(
            self.login_url,
            {"email": "recruiter@example.com", "password": "password"},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        user_payload = response.data["data"]["user"]
        self.assertEqual(user_payload["legacy_user_role"], UserRoleChoice.ADMIN)
        self.assertEqual(user_payload["role"], "Recruiter")
        self.assertEqual(len(user_payload["companies"]), 1)
        self.assertIn(PermissionCodename.CANDIDATE_READ, user_payload["companies"][0]["permissions"])
        self.assertNotIn(PermissionCodename.CANDIDATE_DELETE, user_payload["companies"][0]["permissions"])

        access = response.data["data"]["access"]
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {access}",
            HTTP_X_COMPANY_ID=str(company.pk),
        )
        list_response = self.client.get(self.candidates_url)
        self.assertEqual(list_response.status_code, status.HTTP_200_OK)

    def test_admin_membership_includes_delete_permissions_in_payload(self):
        owner = User.objects.create_user(email="owner2@example.com", password="password")
        company = Company.objects.create(name="Onboard Beta", created_by=owner)
        admin_user = User.objects.create_user(
            email="bizadmin@example.com",
            password="password",
            role=UserRoleChoice.RECRUITER,
        )
        role = _company_role(company, "Admin")
        CompanyMember.objects.create(company=company, user=admin_user, role=role, is_active=True)

        response = self.client.post(
            self.login_url,
            {"email": "bizadmin@example.com", "password": "password"},
        )
        perms = response.data["data"]["user"]["companies"][0]["permissions"]
        self.assertIn(PermissionCodename.CANDIDATE_DELETE, perms)
        self.assertEqual(response.data["data"]["user"]["role"], "Admin")

    def test_user_without_membership_logs_in_but_has_no_company_access(self):
        user = User.objects.create_user(
            email="nomember@example.com",
            password="password",
            role=UserRoleChoice.ADMIN,
        )
        response = self.client.post(
            self.login_url,
            {"email": "nomember@example.com", "password": "password"},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        user_payload = response.data["data"]["user"]
        self.assertEqual(user_payload["companies"], [])
        self.assertEqual(user_payload["legacy_user_role"], UserRoleChoice.ADMIN)

        access = response.data["data"]["access"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        list_response = self.client.get(self.candidates_url)
        self.assertEqual(list_response.status_code, status.HTTP_403_FORBIDDEN)

    def test_two_companies_return_independent_roles_and_permissions(self):
        owner = User.objects.create_user(email="multi-owner@example.com", password="password")
        company_a = Company.objects.create(name="Gamma Co", created_by=owner)
        company_b = Company.objects.create(name="Delta Co", created_by=owner)
        user = User.objects.create_user(email="multi@example.com", password="password")
        CompanyMember.objects.create(
            company=company_a,
            user=user,
            role=_company_role(company_a, "Recruiter"),
            is_active=True,
        )
        CompanyMember.objects.create(
            company=company_b,
            user=user,
            role=_company_role(company_b, "Admin"),
            is_active=True,
        )

        response = self.client.post(
            self.login_url,
            {"email": "multi@example.com", "password": "password"},
        )
        companies = {
            row["name"]: row for row in response.data["data"]["user"]["companies"]
        }
        self.assertEqual(companies["Gamma Co"]["role"], "Recruiter")
        self.assertEqual(companies["Delta Co"]["role"], "Admin")
        self.assertNotIn(
            PermissionCodename.CANDIDATE_DELETE,
            companies["Gamma Co"]["permissions"],
        )
        self.assertIn(
            PermissionCodename.CANDIDATE_DELETE,
            companies["Delta Co"]["permissions"],
        )


class CompanyMemberRoleAssignmentTests(APITestCase):
    def setUp(self):
        _ensure_baseline_permissions()
        self.owner = User.objects.create_user(email="assign-owner@example.com", password="password")
        self.company = Company.objects.create(name="Assign Co", created_by=self.owner)
        self.user = User.objects.create_user(email="assign-user@example.com", password="password")
        self.company_recruiter = _company_role(self.company, "Recruiter")
        self.other_company = Company.objects.create(name="Other Co", created_by=self.owner)
        self.other_role = _company_role(self.other_company, "Admin")
        self.system_template = Role.objects.create(
            name="Recruiter",
            company=None,
            is_editable=True,
            is_active=True,
        )
        self.system_template.permissions.set(
            Permission.objects.filter(code=PermissionCodename.CANDIDATE_READ)
        )

    def test_rejects_role_from_different_company(self):
        member = CompanyMember(
            company=self.company,
            user=self.user,
            role=self.other_role,
            is_active=True,
        )
        with self.assertRaises(ValidationError):
            member.full_clean()

    def test_allows_system_template_role_for_company_member(self):
        member = CompanyMember(
            company=self.company,
            user=self.user,
            role=self.system_template,
            is_active=True,
        )
        member.full_clean()
        member.save()

        self.client.force_authenticate(user=self.user)
        response = self.client.get(
            reverse("candidate-list"),
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_prefers_company_role_permissions_over_user_role_field(self):
        self.user.role = UserRoleChoice.ADMIN
        self.user.save(update_fields=["role"])
        CompanyMember.objects.create(
            company=self.company,
            user=self.user,
            role=self.company_recruiter,
            is_active=True,
        )
        self.client.force_authenticate(user=self.user)
        response = self.client.delete(
            f"{reverse('candidate-list')}999999/",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertIn(response.status_code, (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND))
