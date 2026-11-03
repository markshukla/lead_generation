"""
Company Selectors
=================
Read/query helpers for company and membership access.
"""

from django.db.models import QuerySet

from apps.companies.choices import CompanyStatus, equivalent_permission_codes
from apps.companies.models import Company, CompanyMember, Permission, Role


def get_active_memberships_for_user(*, user) -> QuerySet[CompanyMember]:
    """Return active memberships for active companies and roles."""
    return (
        CompanyMember.objects.filter(
            user=user,
            is_active=True,
            company__is_active=True,
            company__status=CompanyStatus.ACTIVE,
            role__is_active=True,
        )
        .select_related("company", "role")
        .order_by("company__name", "company_id")
    )


def get_active_membership(*, user, company_id: str) -> CompanyMember | None:
    """Return the active membership for a user and company."""
    return get_active_memberships_for_user(user=user).filter(company_id=company_id).first()


def get_single_active_membership(*, user) -> CompanyMember | None:
    """Return the single active membership for the user when exactly one exists."""
    memberships = list(get_active_memberships_for_user(user=user)[:2])
    if len(memberships) == 1:
        return memberships[0]
    return None


def resolve_company_membership(
    *,
    user,
    company_id_header: str | None = None,
    allow_default: bool = True,
) -> CompanyMember | None:
    """
    Resolve the active membership for the requested company context.

    ``X-Company-Id`` is treated only as a requested context and must always map
    to an active membership.

    When ``allow_default`` is ``False``, callers are enforcing an explicit
    company-scoped request and no implicit membership fallback is allowed.
    """
    requested_company_id = str(company_id_header).strip() if company_id_header else ""
    if requested_company_id:
        return get_active_membership(user=user, company_id=requested_company_id)

    if not allow_default:
        return None

    membership = get_single_active_membership(user=user)
    if membership is not None:
        return membership

    return get_active_memberships_for_user(user=user).order_by("company_id").first()


def get_active_member_user_ids(*, company_id: str) -> list[int]:
    """Return active member user IDs for the company."""
    return list(
        CompanyMember.objects.filter(
            company_id=company_id,
            is_active=True,
            company__is_active=True,
            company__status=CompanyStatus.ACTIVE,
            role__is_active=True,
        ).values_list("user_id", flat=True)
    )


def get_active_members_for_company(*, company_id: str):
    """Return active company memberships with user and role prefetched."""
    return (
        CompanyMember.objects.filter(
            company_id=company_id,
            is_active=True,
            company__is_active=True,
            company__status=CompanyStatus.ACTIVE,
            role__is_active=True,
        )
        .select_related("user", "role")
        .order_by("user__first_name", "user__last_name", "user__email")
    )


def resolve_company_id_for_user(*, user, company_id_header: str | None = None) -> str | None:
    """
    Resolve tenant company for assignee dropdowns and owner validation.

    Prefers ``X-Company-Id`` when present; otherwise uses the user's sole active
    membership, then the first active company they belong to.

    This helper intentionally preserves legacy single-company fallback for
    non-permission helpers. Protected endpoints must use
    ``resolve_company_membership(..., allow_default=False)`` through
    ``HasCompanyPermission``.
    """
    membership = resolve_company_membership(
        user=user,
        company_id_header=company_id_header,
        allow_default=True,
    )
    if membership is not None:
        return str(membership.company_id)

    company = get_companies_for_user(user=user).order_by("id").first()
    if company:
        return str(company.pk)

    return None


def get_companies_for_user(*, user):
    """Return active companies visible to the user."""
    return Company.objects.filter(
        members__user=user,
        members__is_active=True,
        members__role__is_active=True,
        is_active=True,
        status=CompanyStatus.ACTIVE,
    ).distinct()


def get_system_roles_queryset():
    """Return active system role templates."""
    return Role.objects.filter(company__isnull=True, is_active=True)


def get_user_permission_codes_for_company(*, user, company) -> list[str]:
    """Return all effective permission codes for the user's active role in the company."""
    membership = get_active_membership(user=user, company_id=str(company.pk))
    if membership is None or membership.role_id is None:
        return []
    return list(membership.role.permissions.order_by("code").values_list("code", flat=True))


def user_has_company_permission(*, user, company, permission_code: str) -> bool:
    """Return True when the user has the given permission in the company."""
    codes = equivalent_permission_codes(permission_code)
    if not codes:
        return False
    return CompanyMember.objects.filter(
        user=user,
        company=company,
        is_active=True,
        company__is_active=True,
        company__status=CompanyStatus.ACTIVE,
        role__is_active=True,
        role__permissions__code__in=codes,
    ).exists()


def get_permission_queryset():
    """Return all permissions for serializer FK validation."""
    return Permission.objects.all().order_by("code")
