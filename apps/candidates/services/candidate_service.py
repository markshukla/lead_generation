"""
Candidate Service
=================
Business logic for candidate CRUD operations, file handling,
status updates, and bulk actions.

All database mutations go through this layer — views and serializers
should stay thin.
"""

import csv
import io
import logging
from typing import Optional

from django.db import transaction
from django.http import HttpResponse

from apps.candidates.models import Candidate
from apps.candidates.choices import CandidateStatus

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Retrieval helpers
# ---------------------------------------------------------------------------

def get_candidate_queryset(user=None):
    """
    Return the base queryset for candidates.

    If `user` is provided and is not staff, scope results to candidates
    owned by that user.
    """
    qs = Candidate.objects.select_related("user", "linkedin_raw_data")
    if user and not user.is_staff:
        qs = qs.filter(user=user)
    return qs.order_by("-created_at")


def get_candidate_or_none(pk: int) -> Optional[Candidate]:
    try:
        return Candidate.objects.get(pk=pk)
    except Candidate.DoesNotExist:
        return None


# ---------------------------------------------------------------------------
# Write helpers
# ---------------------------------------------------------------------------

@transaction.atomic
def create_candidate(validated_data: dict, owner=None) -> Candidate:
    """
    Create a new Candidate record.

    `owner` is the requesting user (recruiter); assigned if not explicitly set.
    """
    if owner and "user" not in validated_data:
        validated_data["user"] = owner
    candidate = Candidate(**validated_data)
    candidate.save()
    return candidate


@transaction.atomic
def update_candidate(instance: Candidate, validated_data: dict) -> Candidate:
    """Full or partial update of a Candidate record."""
    for field, value in validated_data.items():
        setattr(instance, field, value)
    instance.save()
    return instance


# ---------------------------------------------------------------------------
# Bulk status actions (used by admin and API)
# ---------------------------------------------------------------------------

def bulk_update_status(queryset, new_status: str) -> int:
    """Update status for a queryset of candidates. Returns update count."""
    return queryset.update(status=new_status)


# ---------------------------------------------------------------------------
# CSV export
# ---------------------------------------------------------------------------

def export_candidates_csv(queryset) -> HttpResponse:
    """
    Stream candidates as a CSV download.

    Suitable for Django admin actions and API endpoints.
    """
    response = HttpResponse(content_type="text/csv")
    response["Content-Disposition"] = 'attachment; filename="candidates.csv"'

    writer = csv.writer(response)
    writer.writerow([
        "Full Name", "Email", "Phone", "Title", "Company",
        "Status", "Source", "Experience (Years)", "Current CTC", "Expected CTC",
    ])

    for c in queryset:
        writer.writerow([
            c.full_name,
            c.primary_email,
            c.phone or "",
            c.current_title or "",
            c.current_company or "",
            c.get_status_display(),
            c.get_source_display(),
            c.years_of_experience or "",
            c.current_ctc or "",
            c.expected_ctc or "",
        ])

    return response
