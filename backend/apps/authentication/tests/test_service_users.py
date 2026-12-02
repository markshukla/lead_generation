"""GET /auth/service/users/: active users for other backends, behind the X-Service-Key header."""

import pytest
from django.urls import reverse
from rest_framework.test import APIClient

from apps.authentication.tests.factories import UserFactory
from apps.companies.models import Company, CompanyMember, Role

KEY = "test-service-key"


@pytest.mark.django_db
class TestServiceUsers:
    @pytest.fixture(autouse=True)
    def _service_key(self, settings):
        settings.SERVICE_API_KEY = KEY
        self.settings = settings

    def setup_method(self):
        self.client = APIClient()
        self.url = reverse("service-users")
        self.asha = UserFactory(first_name="Asha", last_name="Rao", email="asha@example.com", designation="Recruiter")
        self.ben = UserFactory(first_name="Ben", last_name="", email="ben@example.com")
        self.gone = UserFactory(first_name="Inactive", email="gone@example.com", is_active=False)

    def get(self, key=KEY, **params):
        headers = {"HTTP_X_SERVICE_KEY": key} if key is not None else {}
        return self.client.get(self.url, params, **headers)

    def test_lists_active_users_ordered_by_name(self):
        r = self.get()
        assert r.status_code == 200, r.data
        assert r.data["success"] is True
        rows = r.data["data"]
        assert [u["email"] for u in rows] == ["asha@example.com", "ben@example.com"]
        assert rows[0] == {
            "id": self.asha.id, "first_name": "Asha", "last_name": "Rao", "full_name": "Asha Rao",
            "email": "asha@example.com", "designation": "Recruiter",
        }
        assert rows[1]["full_name"] == "Ben"

    def test_wrong_or_missing_key_is_rejected(self):
        assert self.get(key="wrong").status_code == 403
        assert self.get(key=None).status_code in (401, 403)

    def test_user_token_is_not_enough(self):
        self.client.force_authenticate(user=self.asha)
        assert self.get(key=None).status_code in (401, 403)

    def test_switched_off_without_a_key(self):
        self.settings.SERVICE_API_KEY = ""
        r = self.get(key="")
        assert r.status_code == 403
        assert "SERVICE_API_KEY" in str(r.data)

    def test_company_filter(self):
        company = Company.objects.create(name="Acme", created_by=self.asha)
        role = Role.objects.create(name="Recruiter", company=company, is_editable=False)
        CompanyMember.objects.create(company=company, user=self.ben, role=role, is_active=True)
        CompanyMember.objects.create(company=company, user=self.gone, role=role, is_active=True)
        r = self.get(company_id=company.pk)
        assert [u["email"] for u in r.data["data"]] == ["ben@example.com"]
        assert self.get(company_id="abc").status_code == 400
