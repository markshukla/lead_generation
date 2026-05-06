"""
Candidate Service
=================
Business logic for candidate CRUD operations, file handling,
status updates, and bulk actions.

All database mutations go through this layer — views and serializers
should stay thin.
"""

import csv
import logging

from django.db import transaction
from django.http import HttpResponse

from apps.candidates.choices import BulkImportState, CandidateStatus
from apps.candidates.models import Candidate
from core.utils import update_instance

logger = logging.getLogger(__name__)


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
    return update_instance(instance, validated_data)


# ---------------------------------------------------------------------------
# Bulk status actions (used by admin and API)
# ---------------------------------------------------------------------------

def bulk_update_status(queryset, new_status: str) -> int:
    """Update status for a queryset of candidates. Returns update count."""
    return queryset.update(status=new_status)


@transaction.atomic
def update_candidate_status(*, instance: Candidate, new_status: str) -> Candidate:
    """Update a single candidate status."""
    instance.status = new_status
    instance.save(update_fields=["status"])
    return instance


@transaction.atomic
def resume_bulk_upload_drafts(*, user, candidate_ids: list) -> int:
    """
    Mark visible draft bulk-import rows as completed (end of resume bulk upload).

    Only candidates the user may see, in ``draft`` state, and whose id is in
    ``candidate_ids`` are updated. Idempotent: a second call updates 0 rows.
    """
    from apps.candidates import selectors

    if not candidate_ids:
        return 0
    qs = selectors.get_candidate_list_queryset(user=user).filter(
        id__in=candidate_ids,
        bulk_import_state=BulkImportState.DRAFT,
    )
    return qs.update(bulk_import_state=BulkImportState.COMPLETED)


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
        "Expected Joining",
    ])

    for c in queryset.iterator(chunk_size=500):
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
            c.expected_joining.isoformat() if c.expected_joining else "",
        ])

    return response
