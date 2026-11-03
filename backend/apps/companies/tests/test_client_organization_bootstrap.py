"""Bootstrap ClientOrganization from Lead.company_name (Clients list COMPANY column)."""

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.companies.models import ClientOrganization, Company
from apps.companies.services.client_organization_bootstrap import (
    ensure_client_organizations_from_lead_company_names,
)
from apps.leads.models import Lead

User = get_user_model()


class ClientOrganizationBootstrapTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(email="owner@example.com", password="password")
        self.tenant = Company.objects.create(name="CRM Tenant", created_by=self.owner)

    def test_creates_orgs_from_distinct_lead_company_names(self):
        Lead.objects.create(
            owner=self.owner,
            first_name="A",
            last_name="B",
            email="a@xy.com",
            company_name="XY Co",
        )
        Lead.objects.create(
            owner=self.owner,
            first_name="C",
            last_name="D",
            email="c@xy.com",
            company_name="XY Co",
        )
        Lead.objects.create(
            owner=self.owner,
            first_name="E",
            last_name="F",
            email="e@ext.com",
            company_name="External Co",
        )
        created = ensure_client_organizations_from_lead_company_names(tenant_company=self.tenant)
        self.assertEqual(created, 2)
        self.assertTrue(ClientOrganization.objects.filter(name="XY Co", company=self.tenant).exists())
        self.assertTrue(ClientOrganization.objects.filter(name="External Co", company=self.tenant).exists())
        self.assertEqual(
            Lead.objects.filter(company_name="XY Co", client_organization__isnull=False).count(),
            2,
        )
