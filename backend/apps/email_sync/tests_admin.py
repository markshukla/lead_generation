from types import SimpleNamespace

from django.contrib.admin.sites import AdminSite
from django.test import RequestFactory, SimpleTestCase

from apps.email_sync.admin import TeamsChannelConfigAdmin
from apps.email_sync.models import TeamsChannelConfig


class TeamsChannelConfigAdminDeleteProtectionTests(SimpleTestCase):
    def test_teams_channel_config_admin_disables_delete_permission_and_bulk_delete(self):
        site = AdminSite()
        request = RequestFactory().get("/admin/")
        request.user = SimpleNamespace(
            is_active=True,
            is_staff=True,
            has_perm=lambda perm: True,
        )
        admin_obj = TeamsChannelConfigAdmin(TeamsChannelConfig, site)

        self.assertFalse(admin_obj.has_delete_permission(request))
        self.assertNotIn("delete_selected", admin_obj.get_actions(request))
