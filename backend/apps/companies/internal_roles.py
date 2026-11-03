"""
Phase 1 internal role resolution (no CompanyMember required).

Uses system ``Role`` templates (``company IS NULL``) named Admin, Recruiter, or BDM.
"""

from __future__ import annotations

from django.core.exceptions import ValidationError

from apps.companies.choices import equivalent_permission_codes
from apps.companies.models import Permission, Role

INTERNAL_ROLE_NAMES = frozenset({"Admin", "Recruiter", "BDM"})
DEFAULT_INTERNAL_ROLE_NAME = "Recruiter"


def get_internal_system_roles_queryset():
    """Active system templates allowed for direct internal assignment."""
    return Role.objects.filter(
        company__isnull=True,
        is_active=True,
        name__in=INTERNAL_ROLE_NAMES,
    ).order_by("name")


def get_default_internal_role() -> Role | None:
    """Return the default Recruiter system role template."""
    return (
        get_internal_system_roles_queryset()
        .filter(name=DEFAULT_INTERNAL_ROLE_NAME)
        .first()
    )


def resolve_internal_role(user) -> Role | None:
    """Return the user's assigned internal system role, if any."""
    if user is None or not getattr(user, "is_authenticated", False):
        return None
    role_id = getattr(user, "internal_role_id", None)
    if not role_id:
        return None
    role = getattr(user, "internal_role", None)
    if role is None:
        role = Role.objects.filter(pk=role_id, company__isnull=True, is_active=True).first()
    if (
        role is None
        or not getattr(role, "is_active", False)
        or role.name not in INTERNAL_ROLE_NAMES
    ):
        return None
    return role


def validate_internal_role_assignment(*, role: Role | None) -> None:
    """Ensure the role is an allowed system template."""
    if role is None:
        return
    if role.company_id is not None:
        raise ValidationError("Internal role must be a system template (no company).")
    if not role.is_active:
        raise ValidationError("Internal role is inactive.")
    if role.name not in INTERNAL_ROLE_NAMES:
        raise ValidationError(
            f"Unsupported internal role {role.name!r}. "
            f"Allowed: {', '.join(sorted(INTERNAL_ROLE_NAMES))}."
        )


def get_user_permission_codes_for_internal_role(*, user) -> list[str]:
    """Permission codes from the user's direct internal role assignment."""
    role = resolve_internal_role(user)
    if role is None:
        return []
    return list(role.permissions.order_by("code").values_list("code", flat=True))


def user_has_internal_permission(*, user, permission_code: str) -> bool:
    """True when the user's internal role grants ``permission_code`` (with compat aliases)."""
    codes = equivalent_permission_codes(permission_code)
    if not codes:
        return False
    role = resolve_internal_role(user)
    if role is None:
        return False
    return role.permissions.filter(code__in=codes).exists()


def assign_default_internal_role_if_missing(user, *, save: bool = True) -> bool:
    """
    Set default Recruiter system role when the user has no internal role yet.
    Returns True when a default was applied in memory (and saved if ``save``).
    """
    if getattr(user, "internal_role_id", None):
        return False
    default_role = get_default_internal_role()
    if default_role is None:
        return False
    user.internal_role = default_role
    if save and user.pk:
        user.save(update_fields=["internal_role", "updated_at"])
    return True
