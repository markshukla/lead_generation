"""Django Admin: external client company selector on User change form."""

from django import forms
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import Client, TestCase
from django.urls import reverse

from apps.companies.choices_account import UserAccountKind
from apps.companies.client_scope import get_active_client_organization_ids
from apps.companies.models import ClientOrganization, ClientUserAssignment, Company, Role

User = get_user_model()


def _admin_form_post_data(response) -> dict:
    """Build POST data from a rendered admin change/add form (includes inline formsets)."""
    adminform = response.context["adminform"]
    form = adminform.form
    data = {}
    for name, field in form.fields.items():
        if isinstance(field, forms.FileField):
            continue
        value = form[name].value()
        if isinstance(value, (list, tuple)):
            data[name] = [str(item) for item in value]
        elif value is None:
            data[name] = ""
        else:
            data[name] = value

    for inline in response.context.get("inline_admin_formsets", []):
        fs = inline.formset
        prefix = fs.prefix
        data[f"{prefix}-TOTAL_FORMS"] = fs.total_form_count()
        data[f"{prefix}-INITIAL_FORMS"] = fs.initial_form_count()
        data[f"{prefix}-MIN_NUM_FORMS"] = fs.min_num
        data[f"{prefix}-MAX_NUM_FORMS"] = fs.max_num
        for idx, inline_form in enumerate(fs.forms):
            for name in inline_form.fields:
                key = f"{prefix}-{idx}-{name}"
                val = inline_form[name].value()
                data[key] = "" if val is None else val

    data["save"] = "Save"
    if "csrfmiddlewaretoken" in response.context:
        data["csrfmiddlewaretoken"] = response.context["csrfmiddlewaretoken"]
    return data


def _post_data_with_list_fields(response, **overrides):
    """POST helper; multi-select values as lists (Django test client encodes them)."""
    data = _admin_form_post_data(response)
    data.update(overrides)
    for key, val in list(data.items()):
        if isinstance(val, list):
            data[key] = [str(v) for v in val]
    return data


class ExternalClientAdminSelectorTests(TestCase):
    def setUp(self):
        call_command("populate_permissions", verbosity=0)
        self.superuser = User.objects.create_superuser(
            email="super@example.com",
            password="password",
        )
        self.staff = User.objects.create_user(
            email="staff@example.com",
            password="password",
            is_staff=True,
        )
        self.company = Company.objects.create(name="Admin Tenant")
        self.org_a = ClientOrganization.objects.create(
            company=self.company, name="Alpha Client", slug="alpha-client"
        )
        self.org_b = ClientOrganization.objects.create(
            company=self.company, name="Beta Client", slug="beta-client"
        )
        self.external_role = Role.objects.get(name="External Client", company__isnull=True)
        self.external_user = User.objects.create_user(
            email="external@example.com",
            password="password",
            account_kind=UserAccountKind.EXTERNAL_CLIENT,
            external_role=self.external_role,
        )
        self.internal_user = User.objects.create_user(
            email="internal@example.com",
            password="password",
            account_kind=UserAccountKind.INTERNAL,
        )
        self.internal_user.internal_role = Role.objects.get(name="Recruiter", company__isnull=True)
        self.internal_user.save(update_fields=["internal_role"])
        self.client = Client()

    def test_superuser_sees_client_companies_selector_for_external_user(self):
        self.client.force_login(self.superuser)
        url = reverse("admin:authentication_user_change", args=[self.external_user.pk])
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "assigned_client_organizations")
        self.assertContains(response, "Client Company")

    def test_superuser_sees_client_company_field_on_internal_user_too(self):
        self.client.force_login(self.superuser)
        url = reverse("admin:authentication_user_change", args=[self.internal_user.pk])
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        form = response.context["adminform"].form
        self.assertIn("assigned_client_organizations", form.fields)
        self.assertEqual(form.fields["assigned_client_organizations"].label, "Client Company")

    def test_staff_non_superuser_cannot_change_users(self):
        self.client.force_login(self.staff)
        url = reverse("admin:authentication_user_change", args=[self.external_user.pk])
        response = self.client.get(url)
        self.assertEqual(response.status_code, 403)

    def test_superuser_assigns_one_client_persists(self):
        self.client.force_login(self.superuser)
        url = reverse("admin:authentication_user_change", args=[self.external_user.pk])
        get_resp = self.client.get(url)
        payload = _post_data_with_list_fields(
            get_resp,
            assigned_client_organizations=[self.org_a.pk],
        )
        post_resp = self.client.post(url, payload, follow=True)
        self.assertEqual(post_resp.status_code, 200)
        self.assertEqual(
            get_active_client_organization_ids(self.external_user),
            frozenset({self.org_a.pk}),
        )

    def test_superuser_assigns_multiple_clients(self):
        self.client.force_login(self.superuser)
        url = reverse("admin:authentication_user_change", args=[self.external_user.pk])
        get_resp = self.client.get(url)
        payload = _post_data_with_list_fields(
            get_resp,
            assigned_client_organizations=[self.org_a.pk, self.org_b.pk],
        )
        self.client.post(url, payload, follow=True)
        self.assertEqual(
            get_active_client_organization_ids(self.external_user),
            frozenset({self.org_a.pk, self.org_b.pk}),
        )
        self.assertEqual(
            ClientUserAssignment.objects.filter(user=self.external_user).count(),
            2,
        )

    def test_deselected_client_deactivates_assignment(self):
        sync_url = reverse("admin:authentication_user_change", args=[self.external_user.pk])
        self.client.force_login(self.superuser)
        get_resp = self.client.get(sync_url)
        self.client.post(
            sync_url,
            _post_data_with_list_fields(
                get_resp,
                assigned_client_organizations=[self.org_a.pk, self.org_b.pk],
            ),
            follow=True,
        )
        get_resp = self.client.get(sync_url)
        self.client.post(
            sync_url,
            _post_data_with_list_fields(
                get_resp,
                assigned_client_organizations=[self.org_a.pk],
            ),
            follow=True,
        )
        self.assertEqual(
            get_active_client_organization_ids(self.external_user),
            frozenset({self.org_a.pk}),
        )

    def test_external_portal_user_cannot_access_admin(self):
        portal = User.objects.create_user(
            email="portal@external.com",
            password="password",
            account_kind=UserAccountKind.EXTERNAL_CLIENT,
            external_role=self.external_role,
        )
        self.client.force_login(portal)
        response = self.client.get(reverse("admin:index"))
        self.assertEqual(response.status_code, 302)
        self.assertIn("/admin/login/", response.url)

    def test_staff_cannot_assign_clients_via_forged_post(self):
        self.client.force_login(self.staff)
        url = reverse("admin:authentication_user_change", args=[self.external_user.pk])
        post_resp = self.client.post(
            url,
            {
                "email": self.external_user.email,
                "assigned_client_organizations": str(self.org_a.pk),
                "save": "Save",
            },
            follow=True,
        )
        self.assertIn(post_resp.status_code, (403, 302))
        self.assertEqual(
            ClientUserAssignment.objects.filter(
                user=self.external_user,
                client_organization=self.org_a,
                is_active=True,
            ).count(),
            0,
        )

    def test_client_user_assignment_changelist_still_available_to_superuser(self):
        self.client.force_login(self.superuser)
        url = reverse("admin:companies_clientuserassignment_changelist")
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
