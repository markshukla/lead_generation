"""
Phase 2: external client user assignments and client-level data isolation.
"""

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.companies.authorization_service import AuthorizationContext, authorize
from apps.companies.choices import PermissionCodename
from apps.companies.choices_account import UserAccountKind
from apps.companies.client_scope import get_active_client_organization_ids
from apps.companies.models import ClientOrganization, ClientUserAssignment, Company, Role
from apps.jobs.models import JobDescription
from apps.leads.models import Lead

User = get_user_model()


def _ensure_roles():
    call_command("populate_permissions", verbosity=0)


class ClientAssignmentModelTests(TestCase):
    def setUp(self):
        _ensure_roles()
        self.company = Company.objects.create(name="CRM Tenant")
        self.client_a = ClientOrganization.objects.create(
            company=self.company, name="Client Alpha", slug="client-alpha"
        )
        self.client_b = ClientOrganization.objects.create(
            company=self.company, name="Client Beta", slug="client-beta"
        )
        self.external_role = Role.objects.get(name="External Client", company__isnull=True)
        self.ext_user = User.objects.create_user(
            email="ext@client.com",
            password="password",
            account_kind=UserAccountKind.EXTERNAL_CLIENT,
            external_role=self.external_role,
        )
        self.internal = User.objects.create_user(email="internal@crm.com", password="password")
        self.internal.internal_role = Role.objects.get(name="Recruiter", company__isnull=True)
        self.internal.save(update_fields=["internal_role"])

    def test_one_user_multiple_clients(self):
        ClientUserAssignment.objects.create(user=self.ext_user, client_organization=self.client_a)
        ClientUserAssignment.objects.create(user=self.ext_user, client_organization=self.client_b)
        self.assertEqual(
            get_active_client_organization_ids(self.ext_user),
            frozenset({self.client_a.pk, self.client_b.pk}),
        )

    def test_one_client_multiple_users(self):
        other = User.objects.create_user(
            email="ext2@client.com",
            password="password",
            account_kind=UserAccountKind.EXTERNAL_CLIENT,
            external_role=self.external_role,
        )
        ClientUserAssignment.objects.create(user=self.ext_user, client_organization=self.client_a)
        ClientUserAssignment.objects.create(user=other, client_organization=self.client_a)
        self.assertEqual(
            ClientUserAssignment.objects.filter(client_organization=self.client_a, is_active=True).count(),
            2,
        )

    def test_duplicate_assignment_prevented(self):
        ClientUserAssignment.objects.create(user=self.ext_user, client_organization=self.client_a)
        with self.assertRaises(Exception):
            ClientUserAssignment.objects.create(user=self.ext_user, client_organization=self.client_a)

    def test_internal_user_cannot_be_assigned(self):
        assignment = ClientUserAssignment(user=self.internal, client_organization=self.client_a)
        with self.assertRaises(Exception):
            assignment.save()

    def test_revoke_assignment_removes_scope(self):
        row = ClientUserAssignment.objects.create(user=self.ext_user, client_organization=self.client_a)
        self.assertIn(self.client_a.pk, get_active_client_organization_ids(self.ext_user))
        row.is_active = False
        row.save(update_fields=["is_active"])
        self.assertNotIn(self.client_a.pk, get_active_client_organization_ids(self.ext_user))


class ExternalAuthorizationTests(TestCase):
    def setUp(self):
        _ensure_roles()
        self.external_role = Role.objects.get(name="External Client", company__isnull=True)
        self.user = User.objects.create_user(
            email="auth-ext@client.com",
            password="password",
            account_kind=UserAccountKind.EXTERNAL_CLIENT,
            external_role=self.external_role,
        )

    def test_external_without_assignment_denied(self):
        result = authorize(self.user, PermissionCodename.LEAD_READ)
        self.assertFalse(result.allowed)

    def test_external_with_assignment_allowed(self):
        company = Company.objects.create(name="Tenant")
        org = ClientOrganization.objects.create(company=company, name="Acme", slug="acme")
        ClientUserAssignment.objects.create(user=self.user, client_organization=org)
        result = authorize(self.user, PermissionCodename.LEAD_READ)
        self.assertTrue(result.allowed)
        self.assertEqual(result.context, AuthorizationContext.EXTERNAL_CLIENT)
        self.assertIn(org.pk, result.assigned_client_organization_ids)

    def test_external_read_does_not_imply_delete(self):
        company = Company.objects.create(name="Tenant")
        org = ClientOrganization.objects.create(company=company, name="Acme", slug="acme")
        ClientUserAssignment.objects.create(user=self.user, client_organization=org)
        result = authorize(self.user, PermissionCodename.LEAD_DELETE)
        self.assertFalse(result.allowed)


class ClientDataIsolationApiTests(TestCase):
    def setUp(self):
        _ensure_roles()
        self.client = APIClient()
        self.company = Company.objects.create(name="Tenant")
        self.org_x = ClientOrganization.objects.create(company=self.company, name="Org X", slug="org-x")
        self.org_y = ClientOrganization.objects.create(company=self.company, name="Org Y", slug="org-y")
        self.owner = User.objects.create_user(email="owner@crm.com", password="password")
        self.owner.internal_role = Role.objects.get(name="Admin", company__isnull=True)
        self.owner.save(update_fields=["internal_role"])

        self.lead_x = Lead.objects.create(
            owner=self.owner,
            first_name="LX",
            last_name="Contact",
            email="lx@example.com",
            company_name="Org X",
            client_organization=self.org_x,
        )
        self.lead_y = Lead.objects.create(
            owner=self.owner,
            first_name="LY",
            last_name="Contact",
            email="ly@example.com",
            company_name="Org Y",
            client_organization=self.org_y,
        )
        self.job_x = JobDescription.objects.create(
            lead=self.lead_x,
            owner=self.owner,
            client_job_designation="Job X",
            job_location="Remote",
        )
        self.job_y = JobDescription.objects.create(
            lead=self.lead_y,
            owner=self.owner,
            client_job_designation="Job Y",
            job_location="Remote",
        )

        self.candidate = Candidate.objects.create(full_name="Shared Cand", primary_email="shared@example.com")
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job_x,
            lead=self.lead_x,
        )
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job_y,
            lead=self.lead_y,
        )

        self.external_role = Role.objects.get(name="External Client", company__isnull=True)
        self.ext_x = User.objects.create_user(
            email="user-x@external.com",
            password="password",
            account_kind=UserAccountKind.EXTERNAL_CLIENT,
            external_role=self.external_role,
        )
        ClientUserAssignment.objects.create(user=self.ext_x, client_organization=self.org_x)
        self.client.force_authenticate(user=self.ext_x)

    def test_external_lead_list_only_assigned_client(self):
        response = self.client.get("/leads/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in response.data["data"]["results"]}
        self.assertIn(self.lead_x.id, ids)
        self.assertNotIn(self.lead_y.id, ids)

    def test_external_cannot_retrieve_unassigned_lead(self):
        response = self.client.get(f"/leads/{self.lead_y.id}/")
        self.assertIn(response.status_code, (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND))

    def test_external_job_list_scoped(self):
        from apps.jobs import selectors as job_selectors

        visible = job_selectors.get_job_queryset_for_user(user=self.ext_x)
        job_ids = set(visible.values_list("pk", flat=True))
        self.assertIn(self.job_x.id, job_ids)
        self.assertNotIn(self.job_y.id, job_ids)

    def test_external_candidate_visible_when_linked_to_assigned_client_job(self):
        response = self.client.get("/candidates/candidates/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.data.get("data") or response.data
        results = data if isinstance(data, list) else data.get("results", [])
        ids = {row["id"] for row in results}
        self.assertIn(self.candidate.id, ids)

    def test_internal_regression_still_sees_both_leads(self):
        self.client.force_authenticate(user=self.owner)
        response = self.client.get("/leads/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in response.data["data"]["results"]}
        self.assertIn(self.lead_x.id, ids)
        self.assertIn(self.lead_y.id, ids)

    def test_candidate_detail_hides_unauthorized_job_links(self):
        response = self.client.get(f"/candidates/candidates/{self.candidate.id}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = response.data.get("data") or response.data
        links = payload.get("linked_job_postings") or []
        job_ids = {row["job_description_id"] for row in links}
        self.assertIn(self.job_x.id, job_ids)
        self.assertNotIn(self.job_y.id, job_ids)


class MultiClientExternalUserTests(TestCase):
    def setUp(self):
        _ensure_roles()
        self.client = APIClient()
        self.company = Company.objects.create(name="Tenant")
        self.org_a = ClientOrganization.objects.create(company=self.company, name="A", slug="client-a")
        self.org_b = ClientOrganization.objects.create(company=self.company, name="B", slug="client-b")
        owner = User.objects.create_user(email="own@crm.com", password="password")
        owner.internal_role = Role.objects.get(name="Admin", company__isnull=True)
        owner.save(update_fields=["internal_role"])
        self.lead_a = Lead.objects.create(
            owner=owner,
            first_name="A",
            last_name="L",
            email="a@example.com",
            client_organization=self.org_a,
        )
        self.lead_b = Lead.objects.create(
            owner=owner,
            first_name="B",
            last_name="L",
            email="b@example.com",
            client_organization=self.org_b,
        )
        role = Role.objects.get(name="External Client", company__isnull=True)
        self.user = User.objects.create_user(
            email="multi@external.com",
            password="password",
            account_kind=UserAccountKind.EXTERNAL_CLIENT,
            external_role=role,
        )
        ClientUserAssignment.objects.create(user=self.user, client_organization=self.org_a)
        ClientUserAssignment.objects.create(user=self.user, client_organization=self.org_b)
        self.client.force_authenticate(user=self.user)

    def test_multi_client_user_sees_all_assigned_clients_in_one_list(self):
        response = self.client.get("/leads/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in response.data["data"]["results"]}
        self.assertEqual(ids, {self.lead_a.id, self.lead_b.id})


class UnmappedLeadExternalDenialTests(TestCase):
    def setUp(self):
        _ensure_roles()
        self.client = APIClient()
        company = Company.objects.create(name="Tenant")
        org = ClientOrganization.objects.create(company=company, name="Mapped Co", slug="mapped-co")
        owner = User.objects.create_user(email="o2@crm.com", password="password")
        owner.internal_role = Role.objects.get(name="Admin", company__isnull=True)
        owner.save(update_fields=["internal_role"])
        self.mapped = Lead.objects.create(
            owner=owner,
            first_name="M",
            last_name="L",
            email="mapped@example.com",
            client_organization=org,
        )
        self.unmapped = Lead.objects.create(
            owner=owner,
            first_name="U",
            last_name="L",
            email="unmapped@example.com",
            company_name="Guess Me",
        )
        role = Role.objects.get(name="External Client", company__isnull=True)
        ext = User.objects.create_user(
            email="unmap@external.com",
            password="password",
            account_kind=UserAccountKind.EXTERNAL_CLIENT,
            external_role=role,
        )
        ClientUserAssignment.objects.create(user=ext, client_organization=org)
        self.client.force_authenticate(user=ext)

    def test_unmapped_leads_invisible_to_external_user(self):
        response = self.client.get("/leads/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in response.data["data"]["results"]}
        self.assertIn(self.mapped.id, ids)
        self.assertNotIn(self.unmapped.id, ids)


class InactiveAssignmentRevocationTests(TestCase):
    def setUp(self):
        _ensure_roles()
        self.client = APIClient()
        company = Company.objects.create(name="Tenant")
        self.org = ClientOrganization.objects.create(company=company, name="Revoke Co", slug="revoke-co")
        owner = User.objects.create_user(email="o3@crm.com", password="password")
        owner.internal_role = Role.objects.get(name="Admin", company__isnull=True)
        owner.save(update_fields=["internal_role"])
        self.lead = Lead.objects.create(
            owner=owner,
            first_name="R",
            last_name="L",
            email="revoke@example.com",
            client_organization=self.org,
        )
        role = Role.objects.get(name="External Client", company__isnull=True)
        self.ext = User.objects.create_user(
            email="revoke@external.com",
            password="password",
            account_kind=UserAccountKind.EXTERNAL_CLIENT,
            external_role=role,
        )
        self.assignment = ClientUserAssignment.objects.create(
            user=self.ext,
            client_organization=self.org,
        )
        self.client.force_authenticate(user=self.ext)

    def test_inactive_assignment_denies_lead_access(self):
        self.assignment.is_active = False
        self.assignment.save(update_fields=["is_active"])
        result = authorize(self.ext, PermissionCodename.LEAD_READ)
        self.assertFalse(result.allowed)
        response = self.client.get("/leads/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
