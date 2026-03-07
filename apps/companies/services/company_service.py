"""
Company Service
===============
Business logic for company and membership management.
"""

from django.db import transaction

from apps.companies.models import Company, CompanyMember, Role


def get_companies_for_user(user):
    """Return all active companies the user is a member of."""
    return Company.objects.filter(
        members__user=user,
        members__is_active=True,
        is_active=True,
    ).distinct()


@transaction.atomic
def create_company(name: str, domain: str = None, created_by=None) -> Company:
    company = Company.objects.create(name=name, domain=domain, created_by=created_by)
    
    # Auto-clone System Roles (where company=None) to the new company
    system_roles = Role.objects.filter(company__isnull=True, is_active=True)
    for role_template in system_roles:
        role_template.clone_to_company(company)

    return company


@transaction.atomic
def add_member(company: Company, user, role: Role) -> CompanyMember:
    member, _ = CompanyMember.objects.get_or_create(
        company=company,
        user=user,
        defaults={"role": role, "is_active": True},
    )
    return member


@transaction.atomic
def remove_member(company: Company, user) -> None:
    CompanyMember.objects.filter(company=company, user=user, is_active=True).update(
        is_active=False
    )


def user_has_permission(user, company: Company, permission_code: str) -> bool:
    """Check if a user has a specific permission within a company."""
    return CompanyMember.objects.filter(
        user=user,
        company=company,
        is_active=True,
        role__permissions__code=permission_code,
    ).exists()
