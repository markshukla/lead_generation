from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.companies.authorization_service import AuthorizationContext, authorize
from apps.companies.choices import PermissionCodename
from apps.companies.internal_roles import (
    assign_default_internal_role_if_missing,
    get_default_internal_role,
)
from apps.companies.models import Company, CompanyMember, Permission, Role

User = get_user_model()


def _ensure_system_templates():
    call_command("populate_permissions", verbosity=0)


class InternalRoleDefaultTests(TestCase):
    def setUp(self):
        _ensure_system_templates()

    def test_default_internal_role_is_recruiter_system_template(self):
        role = get_default_internal_role()
        self.assertIsNotNone(role)
        self.assertIsNone(role.company_id)
        self.assertEqual(role.name, "Recruiter")

    def test_assign_default_only_when_missing(self):
        user = User.objects.create_user(email="default@example.com", password="password")
        self.assertIsNone(user.internal_role_id)
        applied = assign_default_internal_role_if_missing(user, save=True)
        self.assertTrue(applied)
        user.refresh_from_db()
        self.assertEqual(user.internal_role.name, "Recruiter")

    def test_assign_default_does_not_overwrite_existing(self):
        admin_template = Role.objects.get(name="Admin", company__isnull=True)
        user = User.objects.create_user(email="keep@example.com", password="password")
        user.internal_role = admin_template
        user.save(update_fields=["internal_role"])
        assign_default_internal_role_if_missing(user, save=True)
        user.refresh_from_db()
        self.assertEqual(user.internal_role_id, admin_template.pk)


class InternalRoleAuthorizationTests(TestCase):
    def setUp(self):
        _ensure_system_templates()
        self.recruiter_template = Role.objects.get(name="Recruiter", company__isnull=True)
        self.user = User.objects.create_user(email="internal@example.com", password="password")
        self.user.internal_role = self.recruiter_template
        self.user.save(update_fields=["internal_role"])

    def test_authorize_without_company_header_via_internal_role(self):
        result = authorize(self.user, PermissionCodename.CANDIDATE_READ)
        self.assertTrue(result.allowed)
        self.assertEqual(result.context, AuthorizationContext.INTERNAL)
        self.assertEqual(result.internal_role.pk, self.recruiter_template.pk)

    def test_recruiter_internal_role_denies_delete(self):
        result = authorize(self.user, PermissionCodename.CANDIDATE_DELETE)
        self.assertFalse(result.allowed)

    def test_user_without_internal_role_or_membership_denied(self):
        orphan = User.objects.create_user(email="orphan@example.com", password="password")
        result = authorize(orphan, PermissionCodename.CANDIDATE_READ)
        self.assertFalse(result.allowed)

    def test_internal_role_takes_precedence_over_company_membership(self):
        company = Company.objects.create(name="Legacy Co", created_by=self.user)
        company_admin = Role.objects.create(name="Admin", company=company, is_editable=True)
        company_admin.permissions.set(Permission.objects.all())
        CompanyMember.objects.create(
            company=company,
            user=self.user,
            role=company_admin,
            is_active=True,
        )
        result = authorize(self.user, PermissionCodename.CANDIDATE_DELETE)
        self.assertFalse(result.allowed)


class InternalRoleApiTests(TestCase):
    def setUp(self):
        _ensure_system_templates()
        self.client = APIClient()
        self.recruiter_template = Role.objects.get(name="Recruiter", company__isnull=True)
        self.user = User.objects.create_user(email="api-internal@example.com", password="password")
        self.user.internal_role = self.recruiter_template
        self.user.save(update_fields=["internal_role"])
        self.client.force_authenticate(user=self.user)

    def test_candidate_list_without_membership_or_company_header(self):
        response = self.client.get("/candidates/candidates/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
