"""
Company Service
===============
Business logic for company and membership management.
"""

from django.db import transaction

from apps.companies import selectors as company_selectors
from apps.companies.models import Company, CompanyMember, Role


def get_companies_for_user(user):
    """Return all active companies the user is a member of."""
    return company_selectors.get_companies_for_user(user=user)


def _clone_role_to_company(*, role_template: Role, company: Company) -> Role:
    """Clone a system role template into the given company."""
    clone, created = Role.objects.get_or_create(
        name=role_template.name,
        company=company,
        defaults={
            "description": role_template.description,
            "is_editable": role_template.is_editable,
            "is_active": True,
        },
    )
    if created:
        clone.permissions.set(role_template.permissions.all())
    return clone


@transaction.atomic
def create_company(name: str, domain: str = None, created_by=None) -> Company:
    company = Company.objects.create(name=name, domain=domain, created_by=created_by)
    
    # Auto-clone System Roles (where company=None) to the new company
    system_roles = company_selectors.get_system_roles_queryset()
    for role_template in system_roles:
        _clone_role_to_company(role_template=role_template, company=company)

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
    return company_selectors.user_has_company_permission(
        user=user,
        company=company,
        permission_code=permission_code,
    )
