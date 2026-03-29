"""
Lead Service
============
Business logic for Lead writes.
"""

from django.db import transaction

from apps.leads.models import Lead
from core.utils import update_instance


@transaction.atomic
def create_lead(validated_data: dict, owner) -> Lead:
    validated_data["owner"] = owner
    return Lead.objects.create(**validated_data)


@transaction.atomic
def update_lead(instance: Lead, validated_data: dict) -> Lead:
    return update_instance(instance, validated_data)
