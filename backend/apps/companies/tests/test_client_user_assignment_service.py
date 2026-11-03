"""Tests for ClientUserAssignment sync helpers (admin and tooling)."""

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase

from apps.companies.choices_account import UserAccountKind
from apps.companies.client_scope import get_active_client_organization_ids
from apps.companies.models import ClientOrganization, ClientUserAssignment, Company, Role
from apps.companies.services.client_user_assignment_service import (
    deactivate_all_client_assignments_for_user,
    sync_user_client_assignments,
)

User = get_user_model()


class ClientUserAssignmentServiceTests(TestCase):
    def setUp(self):
        call_command("populate_permissions", verbosity=0)
        self.company = Company.objects.create(name="Tenant Co")
        self.org_a = ClientOrganization.objects.create(
            company=self.company, name="Client A", slug="client-a"
        )
        self.org_b = ClientOrganization.objects.create(
            company=self.company, name="Client B", slug="client-b"
        )
        external_role = Role.objects.get(name="External Client", company__isnull=True)
        self.ext = User.objects.create_user(
            email="ext-service@example.com",
            password="password",
            account_kind=UserAccountKind.EXTERNAL_CLIENT,
            external_role=external_role,
        )

    def test_sync_creates_single_assignment(self):
        sync_user_client_assignments(user=self.ext, client_organization_ids=[self.org_a.pk])
        rows = ClientUserAssignment.objects.filter(user=self.ext, is_active=True)
        self.assertEqual(rows.count(), 1)
        self.assertEqual(rows.first().client_organization_id, self.org_a.pk)

    def test_sync_multiple_without_duplicates(self):
        sync_user_client_assignments(
            user=self.ext,
            client_organization_ids=[self.org_a.pk, self.org_b.pk],
        )
        sync_user_client_assignments(
            user=self.ext,
            client_organization_ids=[self.org_a.pk, self.org_b.pk],
        )
        self.assertEqual(
            ClientUserAssignment.objects.filter(user=self.ext).count(),
            2,
        )
        self.assertEqual(
            ClientUserAssignment.objects.filter(user=self.ext, is_active=True).count(),
            2,
        )

    def test_deselect_deactivates_assignment(self):
        sync_user_client_assignments(
            user=self.ext,
            client_organization_ids=[self.org_a.pk, self.org_b.pk],
        )
        sync_user_client_assignments(user=self.ext, client_organization_ids=[self.org_a.pk])
        active = set(get_active_client_organization_ids(self.ext))
        self.assertEqual(active, {self.org_a.pk})
        self.assertTrue(
            ClientUserAssignment.all_objects.filter(
                user=self.ext,
                client_organization=self.org_b,
                is_active=False,
            ).exists()
        )

    def test_reactivate_previously_inactive_assignment(self):
        row = ClientUserAssignment.objects.create(
            user=self.ext,
            client_organization=self.org_a,
            is_active=False,
        )
        sync_user_client_assignments(user=self.ext, client_organization_ids=[self.org_a.pk])
        row.refresh_from_db()
        self.assertTrue(row.is_active)

    def test_deactivate_all_for_internal_conversion(self):
        sync_user_client_assignments(user=self.ext, client_organization_ids=[self.org_a.pk])
        deactivate_all_client_assignments_for_user(user=self.ext)
        self.assertEqual(get_active_client_organization_ids(self.ext), frozenset())
        self.assertTrue(
            ClientUserAssignment.all_objects.filter(
                user=self.ext,
                client_organization=self.org_a,
                is_active=False,
            ).exists()
        )
