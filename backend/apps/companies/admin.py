"""
Companies Admin
===============
"""

from django.contrib import admin
from django.db import models
from django.db.models import Count, Q

from apps.companies.choices_account import UserAccountKind
from apps.companies.external_roles import EXTERNAL_CLIENT_ROLE_NAME, get_external_system_role_queryset
from apps.companies.models import (
    ClientOrganization,
    ClientUserAssignment,
    Company,
    CompanyMember,
    Permission,
    Role,
)


@admin.register(Permission)
class PermissionAdmin(admin.ModelAdmin):
    list_display  = ["id", "name", "code"]
    search_fields = ["name", "code"]
    ordering      = ["code"]


class RoleScopeFilter(admin.SimpleListFilter):
    title = "role scope"
    parameter_name = "scope"

    def lookups(self, request, model_admin):
        return (
            ("system", "System templates (no company)"),
            ("company", "Company-specific roles"),
        )

    def queryset(self, request, queryset):
        if self.value() == "system":
            return queryset.filter(company__isnull=True)
        if self.value() == "company":
            return queryset.filter(company__isnull=False)
        return queryset


@admin.register(Role)
class RoleAdmin(admin.ModelAdmin):
    list_display = [
        "id",
        "name",
        "role_scope",
        "company",
        "permission_count",
        "active_member_count",
        "is_editable",
    ]
    list_filter = [RoleScopeFilter, "is_editable", "company"]
    search_fields = ["name", "company__name"]
    filter_horizontal = ["permissions"]
    ordering = [models.F("company").asc(nulls_first=True), "name"]
    readonly_fields = ["created_at", "updated_at"]

    fieldsets = (
        (
            None,
            {
                "fields": ("name", "description", "company", "is_editable", "is_active"),
                "description": (
                    "System templates have no company and are cloned when a new company is "
                    "created. Company-specific roles apply only to that company. "
                    "Users receive permissions through CompanyMember → Role assignments."
                ),
            },
        ),
        ("Permissions", {"fields": ("permissions",)}),
        ("Audit", {"fields": ("created_at", "updated_at"), "classes": ("collapse",)}),
    )

    def get_queryset(self, request):
        return (
            super()
            .get_queryset(request)
            .select_related("company")
            .annotate(
                _permission_count=Count("permissions", distinct=True),
                _active_member_count=Count(
                    "members",
                    filter=Q(members__is_active=True),
                    distinct=True,
                ),
            )
        )

    @admin.display(description="Scope", ordering="company")
    def role_scope(self, obj: Role) -> str:
        return "System template" if obj.company_id is None else "Company role"

    @admin.display(description="Permissions", ordering="_permission_count")
    def permission_count(self, obj: Role) -> int:
        return getattr(obj, "_permission_count", obj.permissions.count())

    @admin.display(description="Active members", ordering="_active_member_count")
    def active_member_count(self, obj: Role) -> int:
        return getattr(obj, "_active_member_count", obj.members.filter(is_active=True).count())

    def get_form(self, request, obj=None, **kwargs):
        form = super().get_form(request, obj, **kwargs)
        if obj is None and "company" in form.base_fields:
            form.base_fields["company"].help_text = (
                "Leave blank to create a system template (used when new companies are "
                "created). Select a company to create a role for that company only."
            )
        return form


class ClientUserAssignmentInline(admin.TabularInline):
    model = ClientUserAssignment
    extra = 1
    autocomplete_fields = ["user"]
    fields = ("user", "is_active", "created_at")
    readonly_fields = ("created_at",)

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        if db_field.name == "user":
            from apps.authentication.models import User

            kwargs["queryset"] = User.objects.filter(account_kind=UserAccountKind.EXTERNAL_CLIENT)
        return super().formfield_for_foreignkey(db_field, request, **kwargs)

    def has_add_permission(self, request, obj=None):
        return request.user.is_superuser

    def has_change_permission(self, request, obj=None):
        return request.user.is_superuser

    def has_delete_permission(self, request, obj=None):
        return request.user.is_superuser


@admin.register(ClientOrganization)
class ClientOrganizationAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "slug", "company", "is_active", "assigned_user_count", "lead_count")
    list_filter = ("is_active", "company")
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}
    readonly_fields = ("created_at", "updated_at")
    inlines = [ClientUserAssignmentInline]

    def get_queryset(self, request):
        return super().get_queryset(request).annotate(
            _assigned_user_count=Count(
                "user_assignments",
                filter=Q(user_assignments__is_active=True),
                distinct=True,
            ),
            _lead_count=Count("client_contacts", distinct=True),
        )

    @admin.display(description="Assigned users", ordering="_assigned_user_count")
    def assigned_user_count(self, obj: ClientOrganization) -> int:
        return getattr(obj, "_assigned_user_count", 0)

    @admin.display(description="Leads linked", ordering="_lead_count")
    def lead_count(self, obj: ClientOrganization) -> int:
        return getattr(obj, "_lead_count", 0)

    def has_module_permission(self, request):
        return request.user.is_superuser

    def has_view_permission(self, request, obj=None):
        return request.user.is_superuser

    def has_add_permission(self, request):
        return request.user.is_superuser

    def has_change_permission(self, request, obj=None):
        return request.user.is_superuser

    def has_delete_permission(self, request, obj=None):
        return request.user.is_superuser


@admin.register(ClientUserAssignment)
class ClientUserAssignmentAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "client_organization", "is_active", "created_at")
    list_filter = ("is_active", "client_organization__company")
    search_fields = ("user__email", "client_organization__name", "client_organization__slug")
    autocomplete_fields = ["user", "client_organization"]
    readonly_fields = ("created_at", "updated_at")

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        if db_field.name == "user":
            from apps.authentication.models import User

            kwargs["queryset"] = User.objects.filter(account_kind=UserAccountKind.EXTERNAL_CLIENT)
        return super().formfield_for_foreignkey(db_field, request, **kwargs)

    def has_module_permission(self, request):
        return request.user.is_superuser

    def has_view_permission(self, request, obj=None):
        return request.user.is_superuser

    def has_add_permission(self, request):
        return request.user.is_superuser

    def has_change_permission(self, request, obj=None):
        return request.user.is_superuser

    def has_delete_permission(self, request, obj=None):
        return request.user.is_superuser


@admin.register(Company)
class CompanyAdmin(admin.ModelAdmin):
    list_display  = ["id", "name", "domain", "status", "created_by", "created_at"]
    list_filter   = ["status"]
    search_fields = ["name", "domain"]
    ordering      = ["name"]
    readonly_fields = ["created_at", "updated_at"]


@admin.register(CompanyMember)
class CompanyMemberAdmin(admin.ModelAdmin):
    list_display  = ["id", "user", "company", "role", "is_active"]
    list_filter   = ["is_active", "company"]
    search_fields = ["user__email", "company__name"]
    readonly_fields = ["created_at", "updated_at"]

    def _role_queryset_for_company(self, company_id: str | None):
        if not company_id:
            return Role.objects.filter(company__isnull=True).order_by("name")
        return Role.objects.filter(
            models.Q(company_id=company_id) | models.Q(company__isnull=True)
        ).order_by(models.F("company").asc(nulls_first=True), "name")

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        if db_field.name == "role":
            company_id = request.POST.get("company") if request.method == "POST" else None
            view_name = request.resolver_match.view_name if request.resolver_match else ""
            if not company_id and "change" in view_name:
                company_member_id = request.resolver_match.kwargs.get("object_id")
                if company_member_id:
                    try:
                        obj = CompanyMember.objects.get(pk=company_member_id)
                        company_id = str(obj.company_id)
                    except CompanyMember.DoesNotExist:
                        pass
            if company_id or db_field.name == "role":
                kwargs["queryset"] = self._role_queryset_for_company(company_id)
        return super().formfield_for_foreignkey(db_field, request, **kwargs)

    def save_model(self, request, obj, form, change):
        obj.full_clean()
        super().save_model(request, obj, form, change)
