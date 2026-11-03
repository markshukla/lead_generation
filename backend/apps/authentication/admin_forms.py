"""User admin forms (split from admin.py for clarity)."""

from django import forms
from django.contrib.auth.forms import ReadOnlyPasswordHashField
from django.core.exceptions import ValidationError

from apps.authentication.models import User
from apps.companies.choices_account import UserAccountKind
from apps.companies.models import ClientOrganization
from apps.companies.services.client_user_assignment_service import (
    active_assigned_client_organization_ids,
    assignable_client_organizations_queryset,
)


def _client_org_label(obj: ClientOrganization) -> str:
    """Match Clients page COMPANY column (client_organizations.name ← clients.company_name)."""
    return obj.name


class AssignedClientOrganizationsField(forms.ModelMultipleChoiceField):
    def label_from_instance(self, obj: ClientOrganization) -> str:
        return _client_org_label(obj)


def _assigned_client_orgs_field():
    return AssignedClientOrganizationsField(
        queryset=ClientOrganization.objects.none(),
        required=False,
        widget=forms.SelectMultiple(
            attrs={
                "class": "client-company-admin-select",
                "style": "min-width: 20em;",
                "size": "12",
            }
        ),
        label="Client Company",
        help_text=(
            "Populated from unique COMPANY values on the Clients page (clients.company_name). "
            "Choose one or more; saved as Client user assignments for external client users."
        ),
    )


class ExternalClientAssignmentFormMixin:
    """Virtual multi-select backed by ClientUserAssignment rows (field declared on each ModelForm)."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        admin_request = getattr(self, "admin_request", None)
        show_selector = True
        if admin_request is not None and not admin_request.user.is_superuser:
            show_selector = False
        if not show_selector:
            self.fields.pop("assigned_client_organizations", None)
            return

        user_id = self.instance.pk if getattr(self.instance, "pk", None) else None
        self.fields["assigned_client_organizations"].queryset = assignable_client_organizations_queryset(
            user_id=user_id,
            bootstrap_from_leads=True,
        )
        if user_id:
            self.fields["assigned_client_organizations"].initial = list(
                active_assigned_client_organization_ids(user_id=user_id)
            )

    def clean(self):
        cleaned = super().clean()
        kind = cleaned.get("account_kind", UserAccountKind.INTERNAL)
        selected = cleaned.get("assigned_client_organizations")
        if kind != UserAccountKind.EXTERNAL_CLIENT and selected:
            raise ValidationError(
                {
                    "account_kind": (
                        "Set account kind to External client user before saving "
                        "client company assignments."
                    ),
                    "assigned_client_organizations": (
                        "Choose companies only for external client users, or clear "
                        "Chosen before saving as internal."
                    ),
                }
            )
        return cleaned


class UserCreationForm(ExternalClientAssignmentFormMixin, forms.ModelForm):
    assigned_client_organizations = _assigned_client_orgs_field()
    password1 = forms.CharField(label="Password", widget=forms.PasswordInput)
    password2 = forms.CharField(label="Password confirmation", widget=forms.PasswordInput)

    class Meta:
        model = User
        fields = (
            "first_name",
            "last_name",
            "email",
            "profile_picture",
            "account_kind",
            "internal_role",
            "external_role",
            "is_staff",
            "is_superuser",
            "is_active",
        )

    def clean_password2(self):
        p1 = self.cleaned_data.get("password1")
        p2 = self.cleaned_data.get("password2")
        if p1 and p2 and p1 != p2:
            raise ValidationError("Passwords don't match.")
        return p2

    def save(self, commit=True):
        user = super().save(commit=False)
        user.set_password(self.cleaned_data["password1"])
        if commit:
            user.save()
        return user


class UserChangeForm(ExternalClientAssignmentFormMixin, forms.ModelForm):
    assigned_client_organizations = _assigned_client_orgs_field()
    password = ReadOnlyPasswordHashField()

    class Meta:
        model = User
        fields = (
            "first_name",
            "last_name",
            "email",
            "password",
            "profile_picture",
            "cover_picture",
            "designation",
            "links",
            "account_kind",
            "internal_role",
            "external_role",
            "is_staff",
            "is_superuser",
            "is_active",
        )
