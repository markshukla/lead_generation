"""
Display helpers for user role fields in API responses.

Company-scoped business authorization uses ``CompanyMember.role`` and DB
permissions. ``User.role`` (``UserRoleChoice``) is legacy metadata only.
"""

from __future__ import annotations

from apps.companies import selectors as company_selectors
from apps.companies.internal_roles import resolve_internal_role


def resolve_membership_role_name(*, user, company_id: str | None = None) -> str | None:
    """
    Return the effective business role name for API display.

    Phase 1: prefers ``User.internal_role`` when set. Otherwise uses company membership.
    """
    internal = resolve_internal_role(user)
    if internal is not None:
        return internal.name

    memberships = list(company_selectors.get_active_memberships_for_user(user=user))
    if not memberships:
        return None

    if company_id:
        normalized = str(company_id).strip()
        if normalized:
            for membership in memberships:
                if str(membership.company_id) == normalized and membership.role_id:
                    return membership.role.name

    first = memberships[0]
    return first.role.name if first.role_id else None
