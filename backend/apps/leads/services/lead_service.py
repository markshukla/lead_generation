"""
Lead Service
============
Business logic for Lead writes and exports.
"""

import csv

from django.db import transaction
from django.http import HttpResponse

from apps.leads.models import Lead
from core.utils import update_instance


@transaction.atomic
def create_lead(validated_data: dict, owner) -> Lead:
    validated_data["owner"] = owner
    return Lead.objects.create(**validated_data)


@transaction.atomic
def update_lead(instance: Lead, validated_data: dict) -> Lead:
    return update_instance(instance, validated_data)


def export_leads_csv(queryset) -> HttpResponse:
    """Stream leads as a CSV download."""
    response = HttpResponse(content_type="text/csv")
    response["Content-Disposition"] = 'attachment; filename="clients_export.csv"'

    writer = csv.writer(response)
    writer.writerow([
        "First Name", "Last Name", "Email", "Phone", "Role", "Company",
        "Status", "Source", "Created",
    ])

    for lead in queryset.iterator(chunk_size=500):
        writer.writerow([
            lead.first_name or "",
            lead.last_name or "",
            lead.email or "",
            str(lead.phone) if lead.phone else "",
            lead.role or "",
            lead.company_name or "",
            lead.get_status_display(),
            lead.lead_source or "",
            lead.created_at.isoformat() if lead.created_at else "",
        ])

    return response
