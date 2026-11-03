"""
Ensure ClientOrganization rows exist for client company names used on leads.

The Clients UI lists Lead.company_name; external RBAC uses ClientOrganization +
Lead.client_organization. This idempotent helper bridges the two for admin setup
without a separate permission model.
"""

from __future__ import annotations

from django.db import models
from django.utils.text import slugify

from apps.companies.models import ClientOrganization, Company
from apps.leads.models import Client


def _default_tenant_company() -> Company | None:
    return Company.objects.order_by("id").first()


def _slug_for_company_name(name: str) -> str:
    return (slugify(name.strip()) or "client")[:120]


def _distinct_client_company_names() -> list[str]:
    """
    Unique non-empty company names from the clients table (Clients UI COMPANY column).

    Case-insensitive dedupe; preserves first seen spelling from the database.
    Includes inactive contacts so the admin list matches what exists in CRM data.
    """
    qs = (
        Client.objects.exclude(
            models.Q(company_name__isnull=True) | models.Q(company_name="")
        )
        .order_by("company_name", "id")
        .values_list("company_name", flat=True)
    )
    seen: set[str] = set()
    names: list[str] = []
    for raw in qs:
        name = (raw or "").strip()
        if not name:
            continue
        key = name.casefold()
        if key in seen:
            continue
        seen.add(key)
        names.append(name)
    return names


def ensure_client_organizations_from_lead_company_names(
    *,
    tenant_company: Company | None = None,
    link_unmapped_leads: bool = True,
) -> int:
    """
    Create missing ClientOrganization records from distinct Lead.company_name values.

    Returns the number of new ClientOrganization rows created.
    """
    tenant = tenant_company or _default_tenant_company()
    if tenant is None:
        return 0

    names = _distinct_client_company_names()

    created_count = 0
    for name in names:
        slug = _slug_for_company_name(name)
        org, created = ClientOrganization.objects.get_or_create(
            company=tenant,
            slug=slug,
            defaults={"name": name, "is_active": True},
        )
        if created:
            created_count += 1
        elif org.name != name and not org.name:
            ClientOrganization.objects.filter(pk=org.pk).update(name=name)

        if link_unmapped_leads:
            Client.objects.filter(
                client_organization__isnull=True,
                company_name__iexact=name,
                is_active=True,
            ).update(client_organization=org)

    return created_count
