"""
Admin and tooling helpers for ClientUserAssignment rows.

Authorization for API access remains in client_scope.py / authorize(); this module
only persists assignment rows consistently.
"""

from __future__ import annotations

from typing import Iterable

from django.db import models, transaction

from apps.companies.choices_account import UserAccountKind
from apps.companies.models import ClientOrganization, ClientUserAssignment


def assignable_client_organizations_queryset(
    *,
    user_id: int | None = None,
    bootstrap_from_leads: bool = False,
):
    """
    Client organizations selectable in admin.

    Active orgs plus any orgs already tied to an active assignment for ``user_id``.
    When ``bootstrap_from_leads`` is True, ensure rows exist for Lead.company_name values
    (same names as the Clients list COMPANY column).
    """
    if bootstrap_from_leads:
        from apps.companies.services.client_organization_bootstrap import (
            ensure_client_organizations_from_lead_company_names,
        )

        ensure_client_organizations_from_lead_company_names()

    qs = ClientOrganization.objects.select_related("company").order_by(
        "company__name", "name", "id"
    )
    if user_id:
        assigned_ids = ClientUserAssignment.objects.filter(
            user_id=user_id,
            is_active=True,
        ).values_list("client_organization_id", flat=True)
        return qs.filter(models.Q(is_active=True) | models.Q(pk__in=assigned_ids))
    return qs.filter(is_active=True)


def active_assigned_client_organization_ids(*, user_id: int) -> set[int]:
    return set(
        ClientUserAssignment.objects.filter(user_id=user_id, is_active=True).values_list(
            "client_organization_id", flat=True
        )
    )


@transaction.atomic
def sync_user_client_assignments(
    *,
    user,
    client_organization_ids: Iterable[int],
) -> None:
    """
    Make the user's active assignments match ``client_organization_ids``.

    - Creates or reactivates rows for selected orgs.
    - Deactivates (does not delete) rows for deselected orgs.
    """
    if getattr(user, "account_kind", None) != UserAccountKind.EXTERNAL_CLIENT:
        raise ValueError("Cannot sync client assignments for a non-external user.")

    desired = {int(pk) for pk in client_organization_ids}

    if desired:
        org_qs = ClientOrganization.objects.filter(pk__in=desired)
        found = set(org_qs.values_list("pk", flat=True))
        missing = desired - found
        if missing:
            raise ValueError(f"Unknown client organization id(s): {sorted(missing)}")
        already_active_org_ids = set(
            ClientUserAssignment.objects.filter(user_id=user.pk, is_active=True).values_list(
                "client_organization_id", flat=True
            )
        )
        inactive_new = set(
            org_qs.filter(is_active=False)
            .exclude(pk__in=already_active_org_ids)
            .values_list("pk", flat=True)
        )
        if inactive_new:
            raise ValueError(
                "Cannot assign inactive client organizations: "
                f"{sorted(inactive_new)}"
            )

    # Include soft-deleted/inactive rows so we reactivate instead of violating uniq constraint.
    existing = {
        row.client_organization_id: row
        for row in ClientUserAssignment.all_objects.filter(user_id=user.pk)
    }

    for org_id in desired:
        row = existing.get(org_id)
        if row is None:
            ClientUserAssignment.objects.create(
                user=user,
                client_organization_id=org_id,
                is_active=True,
            )
        elif not row.is_active:
            ClientUserAssignment.all_objects.filter(pk=row.pk).update(is_active=True)

    ClientUserAssignment.objects.filter(user_id=user.pk, is_active=True).exclude(
        client_organization_id__in=desired
    ).update(is_active=False)


@transaction.atomic
def deactivate_all_client_assignments_for_user(*, user) -> int:
    """
    Deactivate every assignment when a user is no longer an external client.

    Historical rows are retained for audit; API scope ignores inactive assignments.
    """
    return ClientUserAssignment.objects.filter(user_id=user.pk, is_active=True).update(
        is_active=False
    )
