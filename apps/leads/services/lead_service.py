"""
Lead Service
============
Business logic for Lead CRUD.
"""

from django.db import transaction

from apps.leads.models import Lead


def get_lead_queryset(user=None):
    """Scope queryset to authenticated user's own leads."""
    qs = Lead.objects.select_related("owner").order_by("-created_at")
    if user and user.is_authenticated:
        qs = qs.filter(owner=user)
    else:
        qs = qs.none()
    return qs


@transaction.atomic
def create_lead(validated_data: dict, owner) -> Lead:
    validated_data["owner"] = owner
    return Lead.objects.create(**validated_data)


@transaction.atomic
def update_lead(instance: Lead, validated_data: dict) -> Lead:
    for field, value in validated_data.items():
        setattr(instance, field, value)
    instance.save()
    return instance
