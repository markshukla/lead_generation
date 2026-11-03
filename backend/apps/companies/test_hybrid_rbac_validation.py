"""
Hybrid RBAC validation: internal role, company membership, and API denial messages.
"""

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.companies.authorization_service import AuthorizationContext, authorize
from apps.companies.choices import PermissionCodename
from apps.companies.messages import PERMISSION_DENIED_USER_MESSAGE
from apps.companies.models import Company, CompanyMember, Permission, Role
from apps.companies.management.commands.populate_permissions import DEFAULT_ROLE_PERMISSION_CODES
from core.enums import UserRoleChoice

User = get_user_model()


def _ensure_permissions():
    call_command("populate_permissions", verbosity=0)


def _system_role(name: str) -> Role:
    return Role.objects.get(name=name, company__isnull=True, is_active=True)


class HybridAuthorizeTests(TestCase):
    def setUp(self):
        _ensure_permissions()
        self.owner = User.objects.create_user(email="hybrid-owner@example.com", password="password")
        self.company = Company.objects.create(name="Hybrid Co", created_by=self.owner)

        recruiter_codes = [str(c) for c in DEFAULT_ROLE_PERMISSION_CODES["Recruiter"]]
        admin_codes = [str(c) for c in DEFAULT_ROLE_PERMISSION_CODES["Admin"]]
        self.company_recruiter = Role.objects.create(
            name="Recruiter", company=self.company, is_editable=True
        )
        self.company_recruiter.permissions.set(Permission.objects.filter(code__in=recruiter_codes))
        self.company_admin = Role.objects.create(name="Admin", company=self.company, is_editable=True)
        self.company_admin.permissions.set(Permission.objects.filter(code__in=admin_codes))

    def test_internal_recruiter_read_allowed_delete_denied(self):
        user = User.objects.create_user(email="int-rec@example.com", password="password")
        user.internal_role = _system_role("Recruiter")
        user.save(update_fields=["internal_role"])

        read = authorize(user, PermissionCodename.CANDIDATE_READ)
        self.assertTrue(read.allowed)
        self.assertEqual(read.context, AuthorizationContext.INTERNAL)

        delete = authorize(user, PermissionCodename.CANDIDATE_DELETE)
        self.assertFalse(delete.allowed)

    def test_internal_admin_can_read_notes(self):
        user = User.objects.create_user(email="int-admin-notes@example.com", password="password")
        user.internal_role = _system_role("Admin")
        user.save(update_fields=["internal_role"])

        result = authorize(user, PermissionCodename.NOTE_READ)
        self.assertTrue(result.allowed)
        self.assertEqual(result.context, AuthorizationContext.INTERNAL)

    def test_missing_internal_role_and_membership_denied(self):
        user = User.objects.create_user(email="orphan@example.com", password="password")
        result = authorize(user, PermissionCodename.CANDIDATE_READ)
        self.assertFalse(result.allowed)

    def test_inactive_internal_role_falls_back_to_company_membership(self):
        user = User.objects.create_user(email="inactive-int@example.com", password="password")
        active_template = _system_role("Recruiter")
        User.objects.filter(pk=user.pk).update(internal_role_id=active_template.pk)
        inactive = Role.objects.get(pk=active_template.pk)
        inactive.is_active = False
        inactive.save(update_fields=["is_active"])
        user.refresh_from_db()

        CompanyMember.objects.create(
            company=self.company, user=user, role=self.company_recruiter, is_active=True
        )
        result = authorize(
            user,
            PermissionCodename.CANDIDATE_READ,
            company_id_header=str(self.company.pk),
        )
        self.assertTrue(result.allowed)
        self.assertEqual(result.context, AuthorizationContext.COMPANY)

    def test_legacy_user_role_char_does_not_grant_permissions(self):
        user = User.objects.create_user(
            email="legacy-admin@example.com",
            password="password",
            role=UserRoleChoice.ADMIN,
        )
        CompanyMember.objects.create(
            company=self.company, user=user, role=self.company_recruiter, is_active=True
        )
        result = authorize(
            user,
            PermissionCodename.CANDIDATE_DELETE,
            company_id_header=str(self.company.pk),
        )
        self.assertFalse(result.allowed)

    def test_internal_role_preempts_company_admin_delete(self):
        user = User.objects.create_user(email="both@example.com", password="password")
        user.internal_role = _system_role("Recruiter")
        user.save(update_fields=["internal_role"])
        CompanyMember.objects.create(
            company=self.company, user=user, role=self.company_admin, is_active=True
        )
        result = authorize(user, PermissionCodename.CANDIDATE_DELETE)
        self.assertFalse(result.allowed)

    def test_company_recruiter_cannot_delete_with_membership_path(self):
        user = User.objects.create_user(email="co-rec@example.com", password="password")
        CompanyMember.objects.create(
            company=self.company, user=user, role=self.company_recruiter, is_active=True
        )
        result = authorize(
            user,
            PermissionCodename.CANDIDATE_DELETE,
            company_id_header=str(self.company.pk),
        )
        self.assertFalse(result.allowed)

    def test_forged_company_header_denied(self):
        user = User.objects.create_user(email="member-a@example.com", password="password")
        other = Company.objects.create(name="Other Co", created_by=self.owner)
        CompanyMember.objects.create(
            company=self.company, user=user, role=self.company_recruiter, is_active=True
        )
        result = authorize(
            user,
            PermissionCodename.CANDIDATE_READ,
            company_id_header=str(other.pk),
        )
        self.assertFalse(result.allowed)


class PermissionDeniedMessageApiTests(TestCase):
    def setUp(self):
        _ensure_permissions()
        self.client = APIClient()
        self.user = User.objects.create_user(email="msg-test@example.com", password="password")
        self.client.force_authenticate(user=self.user)

    def test_missing_role_returns_standard_permission_message(self):
        response = self.client.get("/candidates/candidates/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(response.data.get("success", True))
        self.assertEqual(
            response.data["error"]["message"],
            PERMISSION_DENIED_USER_MESSAGE,
        )
        self.assertEqual(response.data["error"]["code"], "PERMISSION_DENIED")

    def test_internal_recruiter_delete_returns_standard_message(self):
        self.user.internal_role = Role.objects.get(name="Recruiter", company__isnull=True)
        self.user.save(update_fields=["internal_role"])
        from apps.candidates.models import Candidate

        candidate = Candidate.objects.create(
            full_name="Del Test",
            primary_email="del-test@example.com",
            user=self.user,
        )
        response = self.client.delete(f"/candidates/candidates/{candidate.pk}/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(
            response.data["error"]["message"],
            PERMISSION_DENIED_USER_MESSAGE,
        )


class ClientDataIsolationStatusTests(TestCase):
    """Documents current behavior: per-client company isolation is not implemented."""

    def setUp(self):
        _ensure_permissions()
        self.user = User.objects.create_user(email="scope@example.com", password="password")
        self.user.internal_role = Role.objects.get(name="Recruiter", company__isnull=True)
        self.user.save(update_fields=["internal_role"])
        from apps.leads.models import Lead
        from apps.leads import selectors as lead_selectors

        self.lead_a = Lead.objects.create(
            owner=self.user,
            first_name="A",
            last_name="Lead",
            email="a.client@example.com",
            company_name="LinkedIn",
        )
        self.lead_b = Lead.objects.create(
            owner=self.user,
            first_name="B",
            last_name="Lead",
            email="b.client@example.com",
            company_name="ABC Technologies",
        )
        self.qs = lead_selectors.get_lead_queryset(user=self.user, company_id=None)

    def test_internal_role_sees_all_leads_without_client_scope_filter(self):
        ids = set(self.qs.values_list("id", flat=True))
        self.assertIn(self.lead_a.id, ids)
        self.assertIn(self.lead_b.id, ids)
