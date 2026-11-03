from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse

from apps.companies.models import Company, CompanyMember, Role


User = get_user_model()


class DjangoAdminAccessTests(TestCase):
    def setUp(self):
        self.admin_index_url = reverse("admin:index")

    def test_superuser_can_access_django_admin(self):
        user = User.objects.create_superuser(
            email="platform-superuser@example.com",
            password="password",
        )
        self.client.force_login(user)
        response = self.client.get(self.admin_index_url)
        self.assertEqual(response.status_code, 200)

    def test_staff_non_superuser_keeps_existing_platform_admin_access(self):
        user = User.objects.create_user(
            email="platform-staff@example.com",
            password="password",
            is_staff=True,
        )
        self.client.force_login(user)
        response = self.client.get(self.admin_index_url)
        self.assertEqual(response.status_code, 200)

    def test_company_business_admin_role_does_not_grant_django_admin_access(self):
        user = User.objects.create_user(
            email="business-admin@example.com",
            password="password",
            is_staff=False,
            is_superuser=False,
        )
        company = Company.objects.create(name="Business Admin Co", created_by=user)
        role = Role.objects.create(name="Admin", company=company, is_editable=False)
        CompanyMember.objects.create(company=company, user=user, role=role, is_active=True)

        self.client.force_login(user)
        response = self.client.get(self.admin_index_url)
        self.assertEqual(response.status_code, 302)
        self.assertIn("/admin/login/", response.url)
