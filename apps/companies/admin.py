"""
Companies Admin
===============
"""

from django.contrib import admin
from django.db import models
from django.utils.html import format_html

from apps.companies.models import Company, CompanyMember, Permission, Role


@admin.register(Permission)
class PermissionAdmin(admin.ModelAdmin):
    list_display  = ["id", "name", "code"]
    search_fields = ["name", "code"]
    ordering      = ["code"]


@admin.register(Role)
class RoleAdmin(admin.ModelAdmin):
    list_display  = ["id", "name", "company", "is_editable"]
    list_filter   = ["is_editable", "company"]
    search_fields = ["name"]
    filter_horizontal = ["permissions"]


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

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        if db_field.name == "role":
            if request.method == "POST":
                kwargs["queryset"] = Role.objects.all()
                return super().formfield_for_foreignkey(db_field, request, **kwargs)

            view_name = request.resolver_match.view_name if request.resolver_match else ""
            if "change" in view_name:
                company_member_id = request.resolver_match.kwargs.get('object_id')
                if company_member_id:
                    try:
                        obj = CompanyMember.objects.get(pk=company_member_id)
                        kwargs["queryset"] = Role.objects.filter(
                            models.Q(company=obj.company) | models.Q(company__isnull=True)
                        )
                    except CompanyMember.DoesNotExist:
                        pass
        return super().formfield_for_foreignkey(db_field, request, **kwargs)
