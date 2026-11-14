from types import SimpleNamespace

from django.contrib.admin.sites import AdminSite
from django.test import RequestFactory, SimpleTestCase

from apps.notifications.admin import NotificationAdmin
from apps.notifications.models import Notification


class NotificationAdminDeleteProtectionTests(SimpleTestCase):
    def test_notification_admin_disables_delete_permission_and_bulk_delete(self):
        site = AdminSite()
        request = RequestFactory().get("/admin/")
        request.user = SimpleNamespace(
            is_active=True,
            is_staff=True,
            has_perm=lambda perm: True,
        )
        admin_obj = NotificationAdmin(Notification, site)

        self.assertFalse(admin_obj.has_delete_permission(request))
        self.assertNotIn("delete_selected", admin_obj.get_actions(request))
