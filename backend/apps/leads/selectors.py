"""
Lead Selectors
==============
Read/query helpers for Lead.
"""

from django.db.models import QuerySet

from apps.companies import selectors as company_selectors
from apps.companies.data_scope import apply_phase1_business_scope, uses_internal_role_data_scope
from apps.leads.models import Lead


def get_lead_queryset(*, user=None, company_id: str | None = None) -> QuerySet[Lead]:
    """Return leads visible to the given user."""
    qs = Lead.objects.select_related("owner").order_by("-created_at")
    if not user or not user.is_authenticated:
        return qs.none()
    if user.is_superuser:
        return qs

    from apps.companies.client_scope import apply_lead_client_scope, user_requires_client_scope

    if user_requires_client_scope(user):
        return apply_lead_client_scope(qs, user=user)

    if uses_internal_role_data_scope(user):
        qs = apply_phase1_business_scope(qs, user=user)
    elif company_id:
        membership = company_selectors.get_active_membership(user=user, company_id=str(company_id))
        if membership is None:
            return qs.none()
        member_user_ids = company_selectors.get_active_member_user_ids(company_id=str(company_id))
        if not member_user_ids:
            return qs.none()
        qs = qs.filter(owner_id__in=member_user_ids)
    else:
        qs = qs.filter(owner=user)

    return qs


def lead_email_exists(*, email: str, exclude_pk: int | None = None) -> bool:
    """Return True when another lead already uses the given email."""
    qs = Lead.objects.filter(email__iexact=email)
    if exclude_pk is not None:
        qs = qs.exclude(pk=exclude_pk)
    return qs.exists()


def get_lead_write_queryset(*, user=None, company_id: str | None = None) -> QuerySet[Lead]:
    """Base queryset for FK validation in serializers."""
    return get_lead_queryset(user=user, company_id=company_id)


def get_lead_by_email(*, email: str) -> Lead | None:
    """Return a lead by email."""
    return Lead.objects.filter(email__iexact=email).first()
