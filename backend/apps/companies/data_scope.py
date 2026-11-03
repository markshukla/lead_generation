"""
Phase 1 data visibility helpers (tenant isolation deferred).

When the user has a direct internal role, business modules use organization-wide
visibility (permission checks still apply at the view layer).
Legacy CompanyMember + X-Company-Id team scoping remains when no internal role is set.
"""

from __future__ import annotations

from django.db.models import QuerySet

from apps.companies.internal_roles import resolve_internal_role


def uses_internal_role_data_scope(user) -> bool:
    """True when Phase 1 internal role drives authorization for this user."""
    if user is None or not getattr(user, "is_authenticated", False):
        return False
    if getattr(user, "is_superuser", False):
        return True
    return resolve_internal_role(user) is not None


def apply_phase1_business_scope(qs: QuerySet, *, user) -> QuerySet:
    """
    Restrict or broaden queryset for Phase 1 internal users.

    Internal role (or superuser): return full queryset (org-wide single-tenant mode).
    Otherwise: leave queryset unchanged for callers to apply legacy rules.
    """
    if uses_internal_role_data_scope(user):
        return qs
    return qs
