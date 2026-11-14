from types import SimpleNamespace

from django.contrib.admin.sites import AdminSite
from django.test import RequestFactory, SimpleTestCase

from apps.authentication.admin import EmailPhoneVerificationAdmin, SessionAdmin, UserAdmin
from apps.authentication.models import EmailPhoneVerification, Session, User


class AuthenticationAdminDeleteProtectionTests(SimpleTestCase):
    def setUp(self):
        self.site = AdminSite()
        self.request = RequestFactory().get("/admin/")
        self.request.user = SimpleNamespace(
            is_active=True,
            is_staff=True,
            has_perm=lambda perm: True,
        )

    def test_user_admin_disables_delete_permission_and_bulk_delete(self):
        admin_obj = UserAdmin(User, self.site)

        self.assertFalse(admin_obj.has_delete_permission(self.request))
        self.assertNotIn("delete_selected", admin_obj.get_actions(self.request))

    def test_session_admin_disables_delete_permission_and_bulk_delete(self):
        admin_obj = SessionAdmin(Session, self.site)

        self.assertFalse(admin_obj.has_delete_permission(self.request))
        self.assertNotIn("delete_selected", admin_obj.get_actions(self.request))

    def test_verification_admin_disables_delete_permission_and_bulk_delete(self):
        admin_obj = EmailPhoneVerificationAdmin(EmailPhoneVerification, self.site)

        self.assertFalse(admin_obj.has_delete_permission(self.request))
        self.assertNotIn("delete_selected", admin_obj.get_actions(self.request))
