"""
Candidate Service
=================
Business logic for candidate CRUD operations, file handling,
status updates, and bulk actions.

All database mutations go through this layer — views and serializers
should stay thin.
"""

from typing import Optional

import csv
import logging

from django.db import transaction, IntegrityError
from django.http import HttpResponse

from apps.candidates.choices import (
    BulkImportState,
    CandidateJobLinkSource,
    CandidateJobStage,
)
from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from core.utils import update_instance

logger = logging.getLogger(__name__)

_STATUS_NOT_IN_PAYLOAD = object()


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
    validated_data = dict(validated_data)
    new_status = validated_data.pop("status", _STATUS_NOT_IN_PAYLOAD)
    instance = update_instance(instance, validated_data)
    if new_status is not _STATUS_NOT_IN_PAYLOAD:
        from apps.candidates.services.pipeline_status_service import sync_candidate_pipeline_status

        sync_candidate_pipeline_status(
            candidate=instance,
            target_status=new_status,
            source="candidate_profile",
        )
    return instance


def infer_job_link_source_for_write(*, bulk_import_state) -> CandidateJobLinkSource:
    """Bulk-import draft saves use IMPORT; everything else stays MANUAL attribution."""
    if bulk_import_state == BulkImportState.DRAFT:
        return CandidateJobLinkSource.IMPORT
    return CandidateJobLinkSource.MANUAL


_REPLACE_RECRUITER_SELECTION_SOURCES = (
    CandidateJobLinkSource.MANUAL,
    CandidateJobLinkSource.IMPORT,
)


def link_candidate_to_job_description(
    *,
    user,
    candidate: Candidate,
    job_description_id: int,
    company_id: Optional[str] = None,
    link_source: CandidateJobLinkSource = CandidateJobLinkSource.MANUAL,
) -> CandidateJobCorelation | None:
    """
    Create an active CandidateJobCorelation row when the user may see the job.

    Idempotent per (candidate, job) for active rows (unique constraint safe).

    When attaching a recruiter-selected job from Add/Edit or bulk review, replaces any
    *other* active MANUAL / IMPORT links so the dropdown reflects a single posting.
    Automated links (best_match / referral / other) remain for history/reporting.
    """
    from apps.jobs import selectors as job_selectors

    job = (
        job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
        .filter(pk=job_description_id)
        .first()
    )
    if not job:
        return None

    if link_source in _REPLACE_RECRUITER_SELECTION_SOURCES:
        CandidateJobCorelation.objects.filter(
            candidate_id=candidate.pk,
            source__in=_REPLACE_RECRUITER_SELECTION_SOURCES,
        ).exclude(job_description_id=job.pk).delete()

    existing = CandidateJobCorelation.objects.filter(
        candidate_id=candidate.pk,
        job_description_id=job.pk,
    ).first()
    if existing:
        return existing

    try:
        return CandidateJobCorelation.objects.create(
            candidate=candidate,
            job_description=job,
            lead_id=job.lead_id,
            stage=CandidateJobStage.MATCHED,
            source=link_source,
        )
    except IntegrityError:
        logger.debug(
            "CandidateJobCorelation create race for candidate=%s job=%s",
            candidate.pk,
            job.pk,
        )
        return CandidateJobCorelation.objects.filter(
            candidate_id=candidate.pk,
            job_description_id=job.pk,
        ).first()


# ---------------------------------------------------------------------------
# Bulk status actions (used by admin and API)
# ---------------------------------------------------------------------------

def bulk_update_status(queryset, new_status: str) -> int:
    """Update status for a queryset of candidates. Returns update count."""
    return queryset.update(status=new_status)


@transaction.atomic
def update_candidate_status(*, instance: Candidate, new_status: str) -> Candidate:
    """Update a single candidate status (canonical pipeline field)."""
    from apps.candidates.services.pipeline_status_service import sync_candidate_pipeline_status

    return sync_candidate_pipeline_status(
        candidate=instance,
        target_status=new_status,
        source="candidate_update_status",
    )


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
