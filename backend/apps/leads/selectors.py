"""
Lead Selectors
==============
Read/query helpers for Lead.
"""

from django.db.models import QuerySet

from apps.companies import selectors as company_selectors
from apps.leads.models import Lead


def get_lead_queryset(*, user=None, company_id: str | None = None) -> QuerySet[Lead]:
    """Return leads visible to the given user."""
    qs = Lead.objects.select_related("owner").order_by("-created_at")
    if not user or not user.is_authenticated:
        return qs.none()
    if user.is_superuser or user.is_staff:
        return qs
    if company_id:
        membership = company_selectors.get_active_membership(
            user=user,
            company_id=str(company_id),
        )
        if membership:
            member_user_ids = company_selectors.get_active_member_user_ids(
                company_id=str(company_id)
            )
            if member_user_ids:
                return qs.filter(owner_id__in=member_user_ids)
    return qs.filter(owner=user)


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
