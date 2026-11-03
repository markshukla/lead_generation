from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from apps.companies.models import Company, CompanyMember, Role
from core.enums import UserRoleChoice

User = get_user_model()


class LoginRoleDisplayTests(APITestCase):
    def setUp(self):
        self.login_url = reverse("auth-login")
        self.user = User.objects.create_user(
            email="legacy-role@example.com",
            password="password",
            role=UserRoleChoice.ADMIN,
        )
        self.company = Company.objects.create(name="Role Display Co", created_by=self.user)
        self.membership_role = Role.objects.create(
            name="Recruiter",
            company=self.company,
            is_editable=False,
        )
        CompanyMember.objects.create(
            company=self.company,
            user=self.user,
            role=self.membership_role,
            is_active=True,
        )

    def test_login_top_level_role_uses_company_membership_not_user_role(self):
        response = self.client.post(
            self.login_url,
            {"email": "legacy-role@example.com", "password": "password"},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        user_payload = response.data["data"]["user"]
        self.assertEqual(user_payload["role"], "Recruiter")
        self.assertEqual(user_payload["legacy_user_role"], UserRoleChoice.ADMIN)
        self.assertEqual(user_payload["companies"][0]["role"], "Recruiter")


class ProfileRoleDisplayTests(APITestCase):
    def setUp(self):
        self.profile_url = reverse("profile")
        self.user = User.objects.create_user(
            email="profile-role@example.com",
            password="password",
            role=UserRoleChoice.RECRUITER,
        )
        self.company_a = Company.objects.create(name="Alpha Co", created_by=self.user)
        self.company_b = Company.objects.create(name="Beta Co", created_by=self.user)
        self.role_a = Role.objects.create(name="Admin", company=self.company_a, is_editable=False)
        self.role_b = Role.objects.create(name="BDM", company=self.company_b, is_editable=False)
        CompanyMember.objects.create(
            company=self.company_a, user=self.user, role=self.role_a, is_active=True
        )
        CompanyMember.objects.create(
            company=self.company_b, user=self.user, role=self.role_b, is_active=True
        )
        self.client.force_authenticate(user=self.user)

    def test_profile_role_follows_x_company_id_header(self):
        response = self.client.get(
            self.profile_url,
            HTTP_X_COMPANY_ID=str(self.company_b.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = response.data["data"]
        self.assertEqual(payload["role"], "BDM")
        self.assertEqual(payload["legacy_user_role"], UserRoleChoice.RECRUITER)

    def test_user_role_does_not_grant_business_permission_without_membership(self):
        outsider = User.objects.create_user(
            email="outsider@example.com",
            password="password",
            role=UserRoleChoice.ADMIN,
        )
        self.client.force_authenticate(user=outsider)
        members_url = reverse("company-members")
        response = self.client.get(members_url, HTTP_X_COMPANY_ID=str(self.company_a.pk))
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
