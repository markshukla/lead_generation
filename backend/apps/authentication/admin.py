from django.contrib import admin
from django.contrib.admin.widgets import FilteredSelectMultiple
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.contrib.auth.models import Group
from django.core.exceptions import PermissionDenied

from apps.authentication.admin_forms import UserChangeForm, UserCreationForm
from apps.authentication.models import User, Session, EmailPhoneVerification
from apps.companies.choices_account import UserAccountKind
from apps.companies.external_roles import get_external_system_role_queryset
from apps.companies.internal_roles import (
    assign_default_internal_role_if_missing,
    get_internal_system_roles_queryset,
    validate_internal_role_assignment,
)
from apps.companies.models import ClientUserAssignment
from apps.companies.services.client_user_assignment_service import (
    deactivate_all_client_assignments_for_user,
    sync_user_client_assignments,
)


admin.site.unregister(Group)


class ClientUserAssignmentUserInline(admin.TabularInline):
    model = ClientUserAssignment
    fk_name = "user"
    extra = 0
    autocomplete_fields = ["client_organization"]
    fields = ("client_organization", "is_active", "created_at")
    readonly_fields = ("created_at",)

    def has_add_permission(self, request, obj=None):
        return request.user.is_superuser and obj and obj.account_kind == UserAccountKind.EXTERNAL_CLIENT

    def has_change_permission(self, request, obj=None):
        return request.user.is_superuser

    def has_delete_permission(self, request, obj=None):
        return request.user.is_superuser


class UserAdmin(BaseUserAdmin):
    form = UserChangeForm
    add_form = UserCreationForm

    class Media:
        js = (
            "/admin/js/core.js",
            "/admin/js/SelectBox.js",
            "/admin/js/SelectFilter2.js",
        )

    list_display = (
        "id",
        "first_name",
        "last_name",
        "email",
        "account_kind",
        "internal_role",
        "external_role",
        "is_staff",
        "is_superuser",
        "is_active",
    )
    list_select_related = ("internal_role",)
    search_fields = ("email", "first_name", "last_name")
    ordering = ("created_at",)
    filter_horizontal = ()
    inlines = [ClientUserAssignmentUserInline]

    fieldsets = (
        (None, {"fields": ("email", "password")}),
        (
            "Personal Info",
            {
                "fields": (
                    "first_name",
                    "last_name",
                    "profile_picture",
                    "cover_picture",
                    "designation",
                    "links",
                )
            },
        ),
        (
            "Internal RBAC",
            {
                "fields": ("internal_role",),
                "description": (
                    "Direct system role for API authorization (Admin, Recruiter, BDM). "
                    "New internal users default to Recruiter when saved without a role. "
                    "Leave empty for external client users."
                ),
            },
        ),
        (
            "External client access",
            {
                "fields": ("account_kind", "external_role"),
                "description": (
                    "Set account kind to External client user and assign the External Client "
                    "system role, then choose Client Company (superusers only). "
                    "Assignments are stored as Client user assignments."
                ),
            },
        ),
        ("Permissions", {"fields": ("is_staff", "is_superuser", "is_active")}),
    )
    add_fieldsets = (
        (None, {"fields": ("email", "password1", "password2")}),
        ("Personal Info", {"fields": ("first_name", "last_name")}),
        ("Internal RBAC", {"fields": ("internal_role",)}),
        (
            "External client access",
            {
                "fields": ("account_kind", "external_role"),
                "description": (
                    "For external portal users, set account kind and External Client role, "
                    "then choose client companies."
                ),
            },
        ),
        ("Permissions", {"fields": ("is_staff", "is_superuser", "is_active")}),
    )

    def get_form(self, request, obj=None, **kwargs):
        """
        Return the project User form (includes virtual client-company field).

        Avoid BaseUserAdmin.get_form → modelform_factory, which only allows
        concrete model fields in fieldsets.
        """
        base_form = self.add_form if obj is None else self.form

        class RequestAwareUserAdminForm(base_form):
            admin_request = request

            def __init__(self, *args, **form_kwargs):
                super().__init__(*args, **form_kwargs)
                field = self.fields.get("assigned_client_organizations")
                if field is not None:
                    field.widget = FilteredSelectMultiple(
                        field.label or "Client companies",
                        is_stacked=False,
                    )
                    # Queryset is set before the widget swap; re-sync choices for admin filter UI.
                    field.widget.choices = field.choices

        return RequestAwareUserAdminForm

    def get_fieldsets(self, request, obj=None):
        if not obj:
            fieldsets = self.add_fieldsets
        else:
            fieldsets = super(BaseUserAdmin, self).get_fieldsets(request, obj)
        return self._apply_external_client_access_fields(fieldsets, request, obj)

    def _apply_external_client_access_fields(self, fieldsets, request, obj):
        external_fields = self._external_client_access_fields(request, obj)
        rebuilt = []
        for title, options in fieldsets:
            if title == "External client access":
                options = {**options, "fields": tuple(external_fields)}
            rebuilt.append((title, options))
        return rebuilt

    def _external_client_access_fields(self, request, obj):
        fields = ["account_kind", "external_role"]
        if self._show_client_company_selector(request, obj):
            fields.append("assigned_client_organizations")  # label: Client Company
        return fields

    def _show_client_company_selector(self, request, obj) -> bool:
        return request.user.is_superuser

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        if db_field.name == "internal_role":
            kwargs["queryset"] = get_internal_system_roles_queryset()
        if db_field.name == "external_role":
            kwargs["queryset"] = get_external_system_role_queryset()
        return super().formfield_for_foreignkey(db_field, request, **kwargs)

    def save_model(self, request, obj, form, change):
        incoming_role = form.cleaned_data.get("internal_role")
        account_kind = form.cleaned_data.get("account_kind", UserAccountKind.INTERNAL)
        if account_kind == UserAccountKind.EXTERNAL_CLIENT:
            obj.internal_role = None
            incoming_role = None
        elif account_kind == UserAccountKind.INTERNAL:
            obj.external_role = None
        if incoming_role:
            validate_internal_role_assignment(role=incoming_role)
        if incoming_role and incoming_role.name == "Admin" and not request.user.is_superuser:
            raise PermissionDenied("Only superusers may assign the Admin internal role.")

        super().save_model(request, obj, form, change)
        if account_kind == UserAccountKind.INTERNAL:
            assign_default_internal_role_if_missing(obj, save=True)

    def save_related(self, request, form, formsets, change):
        super().save_related(request, form, formsets, change)
        if not request.user.is_superuser:
            return

        account_kind = form.cleaned_data.get("account_kind")
        if account_kind != UserAccountKind.EXTERNAL_CLIENT:
            if change and "account_kind" in form.changed_data:
                deactivate_all_client_assignments_for_user(user=form.instance)
            return

        selector_changed = "assigned_client_organizations" in form.changed_data
        kind_became_external = change and "account_kind" in form.changed_data
        should_sync_selector = (
            not change or selector_changed or kind_became_external
        )
        if should_sync_selector:
            selected = form.cleaned_data.get("assigned_client_organizations") or []
            sync_user_client_assignments(
                user=form.instance,
                client_organization_ids=[org.pk for org in selected],
            )


class SessionAdmin(admin.ModelAdmin):
    list_display = ("user", "start_time", "end_time", "login_method")
    readonly_fields = ("start_time",)
    list_filter = ("login_method_id",)


class EmailPhoneVerificationAdmin(admin.ModelAdmin):
    list_display = ("id", "email", "phone", "otp", "is_verified", "temp_token")
    readonly_fields = ("email", "phone", "otp", "temp_token")


admin.site.register(User, UserAdmin)
admin.site.register(Session, SessionAdmin)
admin.site.register(EmailPhoneVerification, EmailPhoneVerificationAdmin)
