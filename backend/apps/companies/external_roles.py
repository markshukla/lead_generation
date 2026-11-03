"""
External client user role resolution (Phase 2).
"""

from __future__ import annotations

from apps.companies.choices import equivalent_permission_codes
from apps.companies.choices_account import UserAccountKind
from apps.companies.models import Role

EXTERNAL_CLIENT_ROLE_NAME = "External Client"


def is_external_client_user(user) -> bool:
    if user is None or not getattr(user, "is_authenticated", False):
        return False
    return getattr(user, "account_kind", UserAccountKind.INTERNAL) == UserAccountKind.EXTERNAL_CLIENT


def resolve_external_role(user) -> Role | None:
    if not is_external_client_user(user):
        return None
    role_id = getattr(user, "external_role_id", None)
    if not role_id:
        return None
    role = getattr(user, "external_role", None)
    if role is None:
        role = Role.objects.filter(
            pk=role_id,
            company__isnull=True,
            is_active=True,
            name=EXTERNAL_CLIENT_ROLE_NAME,
        ).first()
    if role is None or not role.is_active:
        return None
    return role


def user_has_external_permission(*, user, permission_code: str) -> bool:
    codes = equivalent_permission_codes(permission_code)
    if not codes:
        return False
    role = resolve_external_role(user)
    if role is None:
        return False
    return role.permissions.filter(code__in=codes).exists()


def get_external_system_role_queryset():
    return Role.objects.filter(
        company__isnull=True,
        is_active=True,
        name=EXTERNAL_CLIENT_ROLE_NAME,
    )
