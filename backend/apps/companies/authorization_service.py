"""
Central authorization entry point for CRM permissions.

Phase 1: internal users authorize via ``User.internal_role`` (system Role template)
without requiring ``CompanyMember``.

Legacy: when ``internal_role`` is unset, company membership + ``X-Company-Id`` still
applies (deferred tenant isolation path).

Platform ``is_superuser`` is an explicit bypass. Legacy ``User.role`` char field is
not used here.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

from apps.companies import selectors as company_selectors
from apps.companies.client_scope import get_active_client_organization_ids
from apps.companies.external_roles import (
    is_external_client_user,
    resolve_external_role,
    user_has_external_permission,
)
from apps.companies.internal_roles import (
    resolve_internal_role,
    user_has_internal_permission,
)
from apps.companies.models import Company, CompanyMember, Role


class AuthorizationContext(str, Enum):
    PLATFORM_SUPERUSER = "platform_superuser"
    INTERNAL = "internal"
    EXTERNAL_CLIENT = "external_client"
    COMPANY = "company"
    DENIED = "denied"


@dataclass(frozen=True)
class AuthorizationResult:
    allowed: bool
    context: AuthorizationContext
    company: Company | None = None
    company_member: CompanyMember | None = None
    internal_role: Role | None = None
    external_role: Role | None = None
    assigned_client_organization_ids: frozenset[int] = frozenset()
    message: str = ""


def _authorize_via_internal_role(user, permission_code: str) -> AuthorizationResult:
    role = resolve_internal_role(user)
    if role is None:
        return AuthorizationResult(
            allowed=False,
            context=AuthorizationContext.DENIED,
            message="No internal role assigned.",
        )
    if not user_has_internal_permission(user=user, permission_code=permission_code):
        return AuthorizationResult(
            allowed=False,
            context=AuthorizationContext.DENIED,
            internal_role=role,
            message=f"Missing permission: {permission_code}",
        )
    return AuthorizationResult(
        allowed=True,
        context=AuthorizationContext.INTERNAL,
        internal_role=role,
    )


def _authorize_via_external_client(user, permission_code: str) -> AuthorizationResult:
    role = resolve_external_role(user)
    if role is None:
        return AuthorizationResult(
            allowed=False,
            context=AuthorizationContext.DENIED,
            message="No external client role assigned.",
        )
    if not user_has_external_permission(user=user, permission_code=permission_code):
        return AuthorizationResult(
            allowed=False,
            context=AuthorizationContext.DENIED,
            external_role=role,
            message=f"Missing permission: {permission_code}",
        )
    org_ids = get_active_client_organization_ids(user)
    if not org_ids:
        return AuthorizationResult(
            allowed=False,
            context=AuthorizationContext.DENIED,
            external_role=role,
            message="No active client organization assignments.",
        )
    return AuthorizationResult(
        allowed=True,
        context=AuthorizationContext.EXTERNAL_CLIENT,
        external_role=role,
        assigned_client_organization_ids=org_ids,
    )


def _authorize_via_company_membership(
    user,
    permission_code: str,
    *,
    company_id_header: str | None,
) -> AuthorizationResult:
    company_member = company_selectors.resolve_company_membership(
        user=user,
        company_id_header=company_id_header,
        allow_default=False,
    )
    if not company_member:
        if company_id_header:
            message = "Invalid, inactive, or unauthorized company access."
        else:
            message = "Missing company context."
        return AuthorizationResult(
            allowed=False,
            context=AuthorizationContext.DENIED,
            message=message,
        )

    company = company_member.company
    if not company_member.role_id or not getattr(company_member.role, "is_active", False):
        return AuthorizationResult(
            allowed=False,
            context=AuthorizationContext.DENIED,
            message="No active role in this company.",
        )

    if getattr(company, "status", None) != "active" or not getattr(company, "is_active", True):
        return AuthorizationResult(
            allowed=False,
            context=AuthorizationContext.DENIED,
            message="Company is inactive.",
        )

    expected_company_id = str(company_id_header).strip() if company_id_header else str(company.id)
    if str(company.id) != expected_company_id:
        return AuthorizationResult(
            allowed=False,
            context=AuthorizationContext.DENIED,
            message="Invalid company context.",
        )

    has_perm = company_selectors.user_has_company_permission(
        user=user,
        company=company,
        permission_code=permission_code,
    )
    if not has_perm:
        return AuthorizationResult(
            allowed=False,
            context=AuthorizationContext.DENIED,
            company=company,
            company_member=company_member,
            message=f"Missing permission: {permission_code}",
        )

    return AuthorizationResult(
        allowed=True,
        context=AuthorizationContext.COMPANY,
        company=company,
        company_member=company_member,
    )


def authorize(
    user,
    permission_code: str | None,
    *,
    company_id_header: str | None = None,
    allow_platform_superuser: bool = True,
) -> AuthorizationResult:
    """
    Resolve whether ``user`` may perform an action requiring ``permission_code``.

    Phase 1 prefers ``User.internal_role`` when set. Otherwise falls back to
    ``CompanyMember`` (requires valid company context).
    """
    if user is None or not getattr(user, "is_authenticated", False):
        return AuthorizationResult(
            allowed=False,
            context=AuthorizationContext.DENIED,
            message="Authentication required.",
        )

    if allow_platform_superuser and getattr(user, "is_superuser", False):
        return AuthorizationResult(
            allowed=True,
            context=AuthorizationContext.PLATFORM_SUPERUSER,
            message="Platform superuser bypass.",
        )

    if not permission_code:
        return AuthorizationResult(
            allowed=False,
            context=AuthorizationContext.DENIED,
            message="Permission code required.",
        )

    if resolve_internal_role(user) is not None:
        return _authorize_via_internal_role(user, permission_code)

    if is_external_client_user(user):
        return _authorize_via_external_client(user, permission_code)

    return _authorize_via_company_membership(
        user,
        permission_code,
        company_id_header=company_id_header,
    )
