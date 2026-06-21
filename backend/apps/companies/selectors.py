"""
Company Selectors
=================
Read/query helpers for company and membership access.
"""

from django.db.models import QuerySet

from apps.companies.models import Company, CompanyMember, Permission, Role


def get_active_memberships_for_user(*, user) -> QuerySet[CompanyMember]:
    """Return active company memberships for a user."""
    return CompanyMember.objects.filter(
        user=user,
        is_active=True,
        company__is_active=True,
    ).select_related("company", "role")


def get_active_membership(*, user, company_id: str) -> CompanyMember | None:
    """Return the active membership for a user and company."""
    return get_active_memberships_for_user(user=user).filter(company_id=company_id).first()


def get_single_active_membership(*, user) -> CompanyMember | None:
    """Return the single active membership for the user when exactly one exists."""
    memberships = list(get_active_memberships_for_user(user=user)[:2])
    if len(memberships) == 1:
        return memberships[0]
    return None


def get_active_member_user_ids(*, company_id: str) -> list[int]:
    """Return active member user IDs for the company."""
    return list(
        CompanyMember.objects.filter(
            company_id=company_id,
            is_active=True,
        ).values_list("user_id", flat=True)
    )


def get_active_members_for_company(*, company_id: str):
    """Return active company memberships with user and role prefetched."""
    return (
        CompanyMember.objects.filter(
            company_id=company_id,
            is_active=True,
            company__is_active=True,
        )
        .select_related("user", "role")
        .order_by("user__first_name", "user__last_name", "user__email")
    )


def resolve_company_id_for_user(*, user, company_id_header: str | None = None) -> str | None:
    """
    Resolve tenant company for assignee dropdowns and owner validation.

    Prefers ``X-Company-Id`` when present; otherwise uses the user's sole active
    membership, then the first active company they belong to.
    """
    if company_id_header and str(company_id_header).strip():
        return str(company_id_header).strip()

    membership = get_single_active_membership(user=user)
    if membership:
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
        is_active=True,
    ).distinct()


def get_system_roles_queryset():
    """Return active system role templates."""
    return Role.objects.filter(company__isnull=True, is_active=True)


def user_has_company_permission(*, user, company, permission_code: str) -> bool:
    """Return True when the user has the given permission in the company."""
    return CompanyMember.objects.filter(
        user=user,
        company=company,
        is_active=True,
        role__permissions__code=permission_code,
    ).exists()


def get_permission_queryset():
    """Return all permissions for serializer FK validation."""
    return Permission.objects.all()
