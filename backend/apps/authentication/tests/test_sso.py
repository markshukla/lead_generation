import pytest
from django.core.cache import cache
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient

from apps.authentication.tests.factories import UserFactory
from apps.companies.choices import PermissionCodename
from apps.companies.models import Company, CompanyMember, Permission, Role


@pytest.mark.django_db
class TestBdmSsoHandoffAndExchange:
    @pytest.fixture(autouse=True)
    def _configure_settings(self, settings):
        settings.SERVICE_API_KEY = "test-shared-service-key"
        settings.BDM_FRONTEND_URL = "http://localhost:3001"
        settings.SSO_HANDOFF_TTL_SECONDS = 60

    def setup_method(self):
        cache.clear()
        self.client = APIClient()
        self.handoff_url = reverse("auth-sso-handoff")
        self.exchange_url = reverse("auth-sso-exchange")
        self.service_users_url = reverse("auth-service-users")

        self.perm_bench = Permission.objects.create(
            code=PermissionCodename.BENCHPOOL_ACCESS,
            name="Access Benchpool / BDM Sourcing",
        )
        self.perm_settings = Permission.objects.create(
            code=PermissionCodename.SETTINGS_EDIT,
            name="Edit Company Settings",
        )
        self.perm_lead_read = Permission.objects.create(
            code=PermissionCodename.LEAD_READ,
            name="View Leads",
        )

        self.company_a = Company.objects.create(name="Company A Tech", domain="companya.test")
        self.company_b = Company.objects.create(name="Company B Systems", domain="companyb.test")

        self.role_admin_a = Role.objects.create(name="admin", company=self.company_a)
        self.role_admin_a.permissions.add(self.perm_bench, self.perm_settings)

        self.role_recruiter_b = Role.objects.create(name="recruiter", company=self.company_b)
        self.role_recruiter_b.permissions.add(self.perm_bench)

        self.role_sales_a = Role.objects.create(name="sales", company=self.company_a)
        self.role_sales_a.permissions.add(self.perm_lead_read)

        self.user_a = UserFactory(email="alice@companya.test", first_name="Alice", last_name="Admin")
        CompanyMember.objects.create(company=self.company_a, user=self.user_a, role=self.role_admin_a)

        self.user_b = UserFactory(email="bob@companyb.test", first_name="Bob", last_name="Recruiter")
        CompanyMember.objects.create(company=self.company_b, user=self.user_b, role=self.role_recruiter_b)

        self.user_sales = UserFactory(email="sam@companya.test", first_name="Sam", last_name="Sales")
        CompanyMember.objects.create(company=self.company_a, user=self.user_sales, role=self.role_sales_a)

        self.user_multi = UserFactory(email="maya@multi.test", first_name="Maya", last_name="Multi")
        CompanyMember.objects.create(company=self.company_a, user=self.user_multi, role=self.role_admin_a)
        CompanyMember.objects.create(company=self.company_b, user=self.user_multi, role=self.role_recruiter_b)

    def test_handoff_requires_authentication(self):
        res = self.client.post(self.handoff_url)
        assert res.status_code == status.HTTP_401_UNAUTHORIZED

    def test_handoff_denied_without_benchpool_permission(self):
        self.client.force_authenticate(user=self.user_sales)
        res = self.client.post(self.handoff_url, HTTP_X_COMPANY_ID=str(self.company_a.id))
        assert res.status_code == status.HTTP_403_FORBIDDEN

    def test_handoff_denied_for_other_company(self):
        self.client.force_authenticate(user=self.user_a)
        res = self.client.post(self.handoff_url, HTTP_X_COMPANY_ID=str(self.company_b.id))
        assert res.status_code == status.HTTP_403_FORBIDDEN

    def test_multi_company_user_requires_explicit_company_header(self):
        self.client.force_authenticate(user=self.user_multi)
        res = self.client.post(self.handoff_url)
        assert res.status_code == status.HTTP_403_FORBIDDEN

        res_a = self.client.post(self.handoff_url, HTTP_X_COMPANY_ID=str(self.company_a.id))
        assert res_a.status_code == status.HTTP_200_OK
        code_a = res_a.data["data"]["code"]

        ex_a = self.client.post(
            self.exchange_url,
            {"code": code_a},
            format="json",
            HTTP_X_SERVICE_KEY="test-shared-service-key",
        )
        assert ex_a.status_code == status.HTTP_200_OK
        assert ex_a.data["data"]["company_id"] == self.company_a.id
        assert ex_a.data["data"]["role"] == "admin"
        assert PermissionCodename.SETTINGS_EDIT in ex_a.data["data"]["permissions"]

    def test_sso_code_is_single_use(self):
        self.client.force_authenticate(user=self.user_b)
        res = self.client.post(self.handoff_url, HTTP_X_COMPANY_ID=str(self.company_b.id))
        assert res.status_code == status.HTTP_200_OK
        code = res.data["data"]["code"]
        assert res.data["data"]["redirect_url"] == f"http://localhost:3001/sso?code={code}"

        first = self.client.post(
            self.exchange_url,
            {"code": code},
            format="json",
            HTTP_X_SERVICE_KEY="test-shared-service-key",
        )
        assert first.status_code == status.HTTP_200_OK
        assert first.data["data"]["user_id"] == self.user_b.id
        assert first.data["data"]["company_id"] == self.company_b.id

        replay = self.client.post(
            self.exchange_url,
            {"code": code},
            format="json",
            HTTP_X_SERVICE_KEY="test-shared-service-key",
        )
        assert replay.status_code == status.HTTP_401_UNAUTHORIZED

    def test_exchange_rejects_wrong_service_key(self):
        res = self.client.post(
            self.exchange_url,
            {"code": "anything"},
            format="json",
            HTTP_X_SERVICE_KEY="wrong-key",
        )
        assert res.status_code == status.HTTP_401_UNAUTHORIZED

    def test_exchange_rechecks_revoked_membership(self):
        self.client.force_authenticate(user=self.user_a)
        code = self.client.post(self.handoff_url, HTTP_X_COMPANY_ID=str(self.company_a.id)).data["data"]["code"]

        CompanyMember.objects.filter(user=self.user_a, company=self.company_a).update(is_active=False)

        res = self.client.post(
            self.exchange_url,
            {"code": code},
            format="json",
            HTTP_X_SERVICE_KEY="test-shared-service-key",
        )
        assert res.status_code == status.HTTP_403_FORBIDDEN

    def test_service_users_directory_scoped_by_company(self):
        unauth = self.client.get(self.service_users_url)
        assert unauth.status_code == status.HTTP_401_UNAUTHORIZED

        res = self.client.get(
            f"{self.service_users_url}?company_id={self.company_b.id}",
            HTTP_X_SERVICE_KEY="test-shared-service-key",
        )
        assert res.status_code == status.HTTP_200_OK
        emails = {u["email"] for u in res.data["data"]}
        assert emails == {"bob@companyb.test", "maya@multi.test"}

    def test_profile_includes_company_permissions(self):
        self.client.force_authenticate(user=self.user_a)
        res = self.client.get(reverse("profile"))
        assert res.status_code == status.HTTP_200_OK
        companies = res.data["data"]["companies"]
        assert len(companies) == 1
        assert companies[0]["id"] == str(self.company_a.id)
        assert PermissionCodename.BENCHPOOL_ACCESS in companies[0]["permissions"]
