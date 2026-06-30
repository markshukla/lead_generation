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
    CandidateStatus,
)
from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.candidates.ats.manager import (
    persist_job_link_ats_score,
    refresh_active_job_link_scores_for_candidate,
    score_and_persist_new_job_link,
)
from core.utils import update_instance

logger = logging.getLogger(__name__)

_STATUS_NOT_IN_PAYLOAD = object()

# Per-job stages that imply the candidate is still in an active hiring pipeline elsewhere.
_ACTIVE_PIPELINE_STAGES_ELSEWHERE = frozenset({
    CandidateJobStage.SHORTLISTED,
    CandidateJobStage.INTERVIEW_L1,
    CandidateJobStage.INTERVIEW_L2,
    CandidateJobStage.OFFER,
    CandidateJobStage.HIRED,
})


def candidate_has_active_pipeline_on_other_jobs(*, candidate_id: int, exclude_job_id: int) -> bool:
    """True when another job still has a non-withdrawn active pipeline stage."""
    return CandidateJobCorelation.objects.filter(
        candidate_id=candidate_id,
        is_active=True,
        stage__in=_ACTIVE_PIPELINE_STAGES_ELSEWHERE,
    ).exclude(job_description_id=exclude_job_id).exists()


def restore_job_shortlist_membership(
    *,
    candidate: Candidate,
    job,
    stage: str = CandidateJobStage.SHORTLISTED,
    link_source: CandidateJobLinkSource | None = None,
) -> CandidateJobCorelation:
    """
    Re-include a candidate in a job's shortlist / best-match pool.

    Clears a prior ``withdrawn`` stage or creates a new active link when none exists.
    """
    link = CandidateJobCorelation.objects.filter(
        candidate_id=candidate.pk,
        job_description_id=job.pk,
        is_active=True,
    ).first()
    if link:
        update_fields = ["stage", "updated_at"]
        link.stage = stage
        if link_source is not None:
            link.source = link_source
            update_fields.append("source")
        link.save(update_fields=update_fields)
        persist_job_link_ats_score(
            link,
            candidate=candidate,
            job=job,
            trigger="restore_shortlist_existing",
        )
        return link

    source = link_source or CandidateJobLinkSource.MANUAL
    try:
        return score_and_persist_new_job_link(
            candidate=candidate,
            job=job,
            stage=stage,
            source=source,
        )
    except IntegrityError:
        link = CandidateJobCorelation.objects.filter(
            candidate_id=candidate.pk,
            job_description_id=job.pk,
            is_active=True,
        ).first()
        if link is None:
            raise
        link.stage = stage
        if link_source is not None:
            link.source = link_source
        link.save(update_fields=["stage", "source", "updated_at"])
        persist_job_link_ats_score(
            link,
            candidate=candidate,
            job=job,
            trigger="restore_shortlist_integrity_recovery",
        )
        return link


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
def update_candidate(
    instance: Candidate,
    validated_data: dict,
    *,
    user=None,
    company_id: Optional[str] = None,
) -> Candidate:
    """Full or partial update of a Candidate record."""
    validated_data = dict(validated_data)
    shortlist_job_id = validated_data.pop("shortlist_job_id", None)
    new_status = validated_data.pop("status", _STATUS_NOT_IN_PAYLOAD)
    instance = update_instance(instance, validated_data)
    refresh_active_job_link_scores_for_candidate(instance, trigger="update_candidate")
    if new_status is not _STATUS_NOT_IN_PAYLOAD:
        from apps.candidates.services.candidate_status_pipeline import sync_candidate_pipeline_status

        sync_candidate_pipeline_status(
            candidate=instance,
            target_status=new_status,
            source="candidate_profile",
        )
        if (
            new_status == CandidateStatus.SHORTLISTED
            and shortlist_job_id is not None
            and user is not None
        ):
            from apps.jobs import selectors as job_selectors

            job = (
                job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
                .filter(pk=shortlist_job_id)
                .first()
            )
            if job:
                restore_job_shortlist_membership(candidate=instance, job=job)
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
    replace_other_recruiter_links: bool = True,
) -> CandidateJobCorelation | None:
    """
    Create an active CandidateJobCorelation row when the user may see the job.

    Idempotent per (candidate, job) for active rows (unique constraint safe).

    When ``replace_other_recruiter_links`` is True and the link is recruiter-selected
    (MANUAL / IMPORT), soft-deletes any *other* active MANUAL / IMPORT links so a
    single dropdown selection reflects one posting. Automated links remain untouched.

    Use ``replace_other_recruiter_links=False`` when syncing multiple recruiter picks.
    """
    from apps.jobs import selectors as job_selectors

    job = (
        job_selectors.job_qs_linkable_for_user(user=user, company_id=company_id)
        .filter(pk=job_description_id)
        .first()
    )
    if not job:
        return None

    if replace_other_recruiter_links and link_source in _REPLACE_RECRUITER_SELECTION_SOURCES:
        CandidateJobCorelation.objects.filter(
            candidate_id=candidate.pk,
            source__in=_REPLACE_RECRUITER_SELECTION_SOURCES,
        ).exclude(job_description_id=job.pk).delete()

    existing = CandidateJobCorelation.objects.filter(
        candidate_id=candidate.pk,
        job_description_id=job.pk,
        is_active=True,
    ).first()
    if existing:
        if existing.stage == CandidateJobStage.WITHDRAWN:
            existing.stage = CandidateJobStage.MATCHED
            existing.save(update_fields=["stage", "updated_at"])
        persist_job_link_ats_score(
            existing,
            candidate=candidate,
            job=job,
            trigger="link_existing",
        )
        return existing

    try:
        return score_and_persist_new_job_link(
            candidate=candidate,
            job=job,
            stage=CandidateJobStage.MATCHED,
            source=link_source,
        )
    except IntegrityError:
        logger.debug(
            "CandidateJobCorelation create race for candidate=%s job=%s",
            candidate.pk,
            job.pk,
        )
        link = CandidateJobCorelation.objects.filter(
            candidate_id=candidate.pk,
            job_description_id=job.pk,
            is_active=True,
        ).first()
        if link:
            persist_job_link_ats_score(
                link,
                candidate=candidate,
                job=job,
                trigger="link_integrity_recovery",
            )
        return link


def sync_recruiter_job_links(
    *,
    user,
    candidate: Candidate,
    job_description_ids: list[int],
    company_id: Optional[str] = None,
    link_source: CandidateJobLinkSource = CandidateJobLinkSource.MANUAL,
) -> None:
    """
    Set recruiter-selected job links to exactly ``job_description_ids``.

    Removes active MANUAL / IMPORT links not in the list, then links each open/active
    id without replacing siblings. Archived/closed historical links listed in
    ``job_description_ids`` are preserved without re-linking. Raises ValueError when
    any *new* job id is inaccessible.
    """
    from apps.jobs import selectors as job_selectors

    ids = list(dict.fromkeys(job_description_ids))
    linkable_ids = set(
        job_selectors.job_qs_linkable_for_user(user=user, company_id=company_id)
        .filter(pk__in=ids)
        .values_list("pk", flat=True)
    )

    CandidateJobCorelation.objects.filter(
        candidate_id=candidate.pk,
        source__in=_REPLACE_RECRUITER_SELECTION_SOURCES,
    ).exclude(job_description_id__in=ids).delete()

    failed: list[int] = []
    for jid in ids:
        if jid in linkable_ids:
            link = link_candidate_to_job_description(
                user=user,
                candidate=candidate,
                job_description_id=jid,
                company_id=company_id,
                link_source=link_source,
                replace_other_recruiter_links=False,
            )
            if not link:
                failed.append(jid)
            continue

        preserved = CandidateJobCorelation.objects.filter(
            candidate_id=candidate.pk,
            job_description_id=jid,
            source__in=_REPLACE_RECRUITER_SELECTION_SOURCES,
            is_active=True,
        ).exclude(stage=CandidateJobStage.WITHDRAWN).exists()
        if not preserved:
            failed.append(jid)

    if failed:
        raise ValueError(
            f"Unable to link job(s) (not found or not accessible): {failed}"
        )


@transaction.atomic
def remove_candidate_from_job_shortlist(
    *,
    user,
    candidate_id: int,
    job,
    company_id: Optional[str] = None,
) -> dict:
    """
    Remove a candidate from a job's Short Listed / best-match pool without deleting data.

    Marks the per-job link as ``withdrawn`` (creates one for rule-only matches). Reverts
    global ``Candidate.status`` from ``shortlisted`` to ``submitted`` when applicable.
    Interview QnA, notes, and the candidate row are preserved.
    """
    from apps.candidates import selectors
    from apps.candidates.services.candidate_status_pipeline import sync_candidate_pipeline_status
    from apps.jobs import selectors as job_selectors

    visible_job = (
        job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
        .filter(pk=job.pk)
        .first()
    )
    if not visible_job:
        raise ValueError("Job is not accessible.")

    candidate = (
        selectors.get_candidate_queryset(user=user)
        .select_for_update()
        .filter(pk=candidate_id)
        .first()
    )
    if not candidate:
        raise ValueError("Candidate is not accessible.")

    previous_status = candidate.status
    link = CandidateJobCorelation.objects.filter(
        candidate_id=candidate.pk,
        job_description_id=visible_job.pk,
        is_active=True,
    ).first()

    if link:
        if link.stage != CandidateJobStage.WITHDRAWN:
            link.stage = CandidateJobStage.WITHDRAWN
            link.save(update_fields=["stage", "updated_at"])
    else:
        try:
            CandidateJobCorelation.objects.create(
                candidate=candidate,
                job_description=visible_job,
                lead_id=visible_job.lead_id,
                stage=CandidateJobStage.WITHDRAWN,
                source=CandidateJobLinkSource.BEST_MATCH,
            )
        except IntegrityError:
            link = CandidateJobCorelation.objects.filter(
                candidate_id=candidate.pk,
                job_description_id=visible_job.pk,
                is_active=True,
            ).first()
            if link and link.stage != CandidateJobStage.WITHDRAWN:
                link.stage = CandidateJobStage.WITHDRAWN
                link.save(update_fields=["stage", "updated_at"])

    if candidate.status == CandidateStatus.SHORTLISTED:
        if not candidate_has_active_pipeline_on_other_jobs(
            candidate_id=candidate.pk,
            exclude_job_id=visible_job.pk,
        ):
            candidate = sync_candidate_pipeline_status(
                candidate=candidate,
                target_status=CandidateStatus.SUBMITTED,
                source="remove_from_shortlist",
            )

    return {
        "candidate_id": candidate.pk,
        "job_id": visible_job.pk,
        "previous_status": previous_status,
        "candidate_status": candidate.status,
        "removed_from_shortlist": True,
    }


# ---------------------------------------------------------------------------
# Status updates
# ---------------------------------------------------------------------------

@transaction.atomic
def update_candidate_status(*, instance: Candidate, new_status: str) -> Candidate:
    """Update a single candidate status (canonical pipeline field)."""
    from apps.candidates.services.candidate_status_pipeline import sync_candidate_pipeline_status

    return sync_candidate_pipeline_status(
        candidate=instance,
        target_status=new_status,
        source="candidate_update_status",
    )


# ---------------------------------------------------------------------------
# Bulk import completion
# ---------------------------------------------------------------------------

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
