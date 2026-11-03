"""
Login/profile company payload helpers (Phase 1 internal role).
"""

from __future__ import annotations

from apps.companies import selectors as company_selectors
from apps.companies.choices import CompanyStatus
from apps.companies.external_roles import is_external_client_user, resolve_external_role
from apps.companies.internal_roles import (
    get_user_permission_codes_for_internal_role,
    resolve_internal_role,
)
from apps.companies.models import ClientUserAssignment, Company


def build_client_organizations_payload(*, user) -> list[dict]:
    if not is_external_client_user(user):
        return []
    rows = (
        ClientUserAssignment.objects.filter(
            user=user,
            is_active=True,
            client_organization__is_active=True,
        )
        .select_related("client_organization")
        .order_by("client_organization__name")
    )
    return [
        {"id": str(row.client_organization_id), "name": row.client_organization.name}
        for row in rows
    ]


def build_external_client_companies_payload(*, user) -> list[dict]:
    """Single portal entry with permissions from external_role (backward-compatible companies[] shape)."""
    role = resolve_external_role(user)
    permissions = (
        list(role.permissions.order_by("code").values_list("code", flat=True))
        if role
        else []
    )
    return [
        {
            "id": "0",
            "name": "Client Portal",
            "domain": None,
            "role": role.name if role else None,
            "permissions": permissions,
        }
    ]


def build_companies_login_payload(*, user) -> list[dict]:
    """
    Build ``companies[]`` for login/profile responses.

    When ``internal_role`` is set, permissions come from that role (single source).
    Legacy memberships without internal_role keep membership role permissions.

    External client users receive a synthetic portal entry via
    ``build_external_client_companies_payload``.
    """
    if is_external_client_user(user):
        return build_external_client_companies_payload(user=user)

    internal = resolve_internal_role(user)
    members = list(company_selectors.get_active_memberships_for_user(user=user))

    if internal:
        permissions = get_user_permission_codes_for_internal_role(user=user)
        role_name = internal.name
        if members:
            return [
                {
                    "id": str(m.company.id),
                    "name": m.company.name,
                    "domain": m.company.domain,
                    "role": role_name,
                    "permissions": permissions,
                }
                for m in members
            ]
        sole_company = (
            Company.objects.filter(is_active=True, status=CompanyStatus.ACTIVE)
            .order_by("id")
        )
        if sole_company.count() == 1:
            company = sole_company.first()
            return [
                {
                    "id": str(company.id),
                    "name": company.name,
                    "domain": company.domain,
                    "role": role_name,
                    "permissions": permissions,
                }
            ]
        return [
            {
                "id": "0",
                "name": "Internal",
                "domain": None,
                "role": role_name,
                "permissions": permissions,
            }
        ]

    return [
        {
            "id": str(m.company.id),
            "name": m.company.name,
            "domain": m.company.domain,
            "role": m.role.name if m.role_id else None,
            "permissions": company_selectors.get_user_permission_codes_for_company(
                user=user,
                company=m.company,
            ),
        }
        for m in members
    ]
