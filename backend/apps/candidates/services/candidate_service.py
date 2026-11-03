"""
Candidate Service
=================
Business logic for candidate CRUD operations, file handling,
status updates, and bulk actions.

All database mutations go through this layer — views and serializers
should stay thin.
"""

from typing import Any, Optional

import csv
import logging

from django.db import transaction, IntegrityError
from django.db.models import Prefetch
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
    create_and_queue_new_job_link,
    dispatch_compute_job_link_ats_score,
    dispatch_refresh_candidate_job_scores,
    persist_job_link_ats_score,
    refresh_active_job_link_scores_for_candidate,
    score_and_persist_new_job_link,
)
from core.storage_errors import StorageConfigurationError, is_storage_configuration_error
from core.utils import update_instance

logger = logging.getLogger(__name__)

_STATUS_NOT_IN_PAYLOAD = object()
_COORDINATOR_NOT_PROVIDED = object()

# Candidate values that can change job-match scoring when stored resume text is
# unavailable and ATS falls back to the structured profile.
_JOB_SCORE_INPUT_FIELDS = frozenset({
    "resume",
    "full_name",
    "current_title",
    "current_designation",
    "skills",
    "years_of_experience",
    "current_location",
    "preferred_location",
    "current_ctc",
    "expected_ctc",
    "notice_period",
})

# Per-job stages that imply the candidate is still in an active hiring pipeline elsewhere.
_ACTIVE_PIPELINE_STAGES_ELSEWHERE = frozenset({
    CandidateJobStage.SHORTLISTED,
    CandidateJobStage.INTERVIEW_L1,
    CandidateJobStage.INTERVIEW_L2,
    CandidateJobStage.OFFER,
    CandidateJobStage.HIRED,
})


def changed_candidate_fields(instance: Candidate, validated_data: dict) -> frozenset[str]:
    """Return persisted candidate fields whose submitted values really changed."""
    changed: set[str] = set()
    for field, value in validated_data.items():
        if not hasattr(instance, field):
            continue
        if field in {"resume", "offer_letter"}:
            current_name = getattr(getattr(instance, field), "name", "") or None
            next_name = getattr(value, "name", "") or None
            if value is not None and not isinstance(value, str):
                changed.add(field)
            elif current_name != next_name:
                changed.add(field)
            continue
        if getattr(instance, field) != value:
            changed.add(field)
    return frozenset(changed)


def candidate_job_score_inputs_changed(instance: Candidate, validated_data: dict) -> bool:
    """Whether this candidate PATCH changes any job-match ATS input."""
    return bool(changed_candidate_fields(instance, validated_data) & _JOB_SCORE_INPUT_FIELDS)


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
    from apps.jobs.services.job_activity import touch_job_last_activity

    membership_changed = False
    link = CandidateJobCorelation.objects.filter(
        candidate_id=candidate.pk,
        job_description_id=job.pk,
        is_active=True,
    ).first()
    if link:
        prior_stage = link.stage
        update_fields = ["stage", "updated_at"]
        link.stage = stage
        if link_source is not None:
            link.source = link_source
            update_fields.append("source")
        if prior_stage != stage:
            membership_changed = True
        link.save(update_fields=update_fields)
        persist_job_link_ats_score(
            link,
            candidate=candidate,
            job=job,
            trigger="restore_shortlist_existing",
        )
        if membership_changed:
            touch_job_last_activity(job.pk)
        return link

    source = link_source or CandidateJobLinkSource.MANUAL
    membership_changed = True
    try:
        created = score_and_persist_new_job_link(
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
        prior_stage = link.stage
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
        membership_changed = prior_stage != stage
        created = link
    if membership_changed:
        touch_job_last_activity(job.pk)
    return created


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
    try:
        candidate.save()
    except Exception as exc:
        if is_storage_configuration_error(exc):
            raise StorageConfigurationError() from exc
        raise
    resume_ai_recovery_deferred = False
    if candidate.resume:
        from apps.candidates.ats.text_sources import (
            dispatch_candidate_resume_ai_recovery,
            sync_candidate_resume_text,
        )

        try:
            sync_outcome = sync_candidate_resume_text(
                candidate,
                force_from_file=True,
                defer_ai_recovery=True,
            )
            if sync_outcome.get("ai_recovery_deferred"):
                resume_ai_recovery_deferred = True
                dispatch_candidate_resume_ai_recovery(
                    candidate.pk,
                    trigger="create_candidate",
                )
        except Exception:
            logger.exception(
                "resume_text_sync_failed candidate_id=%s during create_candidate",
                candidate.pk,
            )
    from apps.candidates.services.candidate_short_summary import (
        dispatch_refresh_candidate_short_summary,
        has_short_summary_inputs,
    )

    if has_short_summary_inputs(candidate) and not resume_ai_recovery_deferred:
        dispatch_refresh_candidate_short_summary(candidate.pk, trigger="create_candidate")
    return candidate


@transaction.atomic
def update_candidate(
    instance: Candidate,
    validated_data: dict,
    *,
    user=None,
    company_id: Optional[str] = None,
    dispatch_job_scores: bool = True,
) -> Candidate:
    """Full or partial update of a Candidate record."""
    validated_data = dict(validated_data)
    shortlist_job_id = validated_data.pop("shortlist_job_id", None)
    pipeline_job_id = validated_data.pop("pipeline_job_id", None)
    new_status = validated_data.pop("status", _STATUS_NOT_IN_PAYLOAD)
    prior_status = instance.status
    changed_fields = changed_candidate_fields(instance, validated_data)
    resume_updated = "resume" in changed_fields
    resume_cleared = resume_updated and validated_data.get("resume") is None
    file_fields_updated = bool(changed_fields & {"resume", "offer_letter"})
    try:
        instance = update_instance(instance, validated_data)
    except Exception as exc:
        if file_fields_updated and is_storage_configuration_error(exc):
            raise StorageConfigurationError() from exc
        raise
    resume_ai_recovery_deferred = False
    if resume_updated:
        from apps.candidates.ats.text_sources import (
            clear_resume_derived_text,
            dispatch_candidate_resume_ai_recovery,
            sync_candidate_resume_text,
        )

        if resume_cleared or not instance.resume:
            clear_resume_derived_text(instance)
        else:
            try:
                sync_outcome = sync_candidate_resume_text(
                    instance,
                    force_from_file=True,
                    defer_ai_recovery=True,
                )
                if sync_outcome.get("ai_recovery_deferred"):
                    resume_ai_recovery_deferred = True
                    dispatch_candidate_resume_ai_recovery(
                        instance.pk,
                        trigger="update_candidate",
                    )
            except Exception:
                logger.exception(
                    "resume_text_sync_failed candidate_id=%s during update_candidate",
                    instance.pk,
                )
    from apps.candidates.services.candidate_short_summary import (
        dispatch_refresh_candidate_short_summary,
        summary_inputs_changed_on_update,
    )

    if summary_inputs_changed_on_update(
        {field: validated_data[field] for field in changed_fields},
        resume_updated=resume_updated,
    ) and not resume_ai_recovery_deferred:
        dispatch_refresh_candidate_short_summary(instance.pk, trigger="update_candidate")
    if dispatch_job_scores and changed_fields & _JOB_SCORE_INPUT_FIELDS:
        dispatch_refresh_candidate_job_scores(instance.pk, trigger="update_candidate")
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
    status_changed = (
        new_status is not _STATUS_NOT_IN_PAYLOAD and new_status != prior_status
    )
    if (
        pipeline_job_id is not None
        and user is not None
        and (changed_fields or status_changed)
    ):
        from apps.jobs.services.job_activity import touch_job_last_activity_for_user

        touch_job_last_activity_for_user(
            int(pipeline_job_id),
            user=user,
            company_id=company_id,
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
    replace_other_recruiter_links: bool = True,
    candidate_coordinator_id: Any = _COORDINATOR_NOT_PROVIDED,
    dispatch_ats: bool = True,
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
        update_fields = ["updated_at"]
        score_refresh_needed = existing.stage == CandidateJobStage.WITHDRAWN or existing.ats_score is None
        if existing.stage == CandidateJobStage.WITHDRAWN:
            existing.stage = CandidateJobStage.MATCHED
            update_fields.append("stage")
        if candidate_coordinator_id is not _COORDINATOR_NOT_PROVIDED:
            existing.candidate_coordinator_id = candidate_coordinator_id
            update_fields.append("candidate_coordinator")
        if len(update_fields) > 1:
            existing.save(update_fields=update_fields)
        if dispatch_ats and score_refresh_needed:
            dispatch_compute_job_link_ats_score(
                existing.pk,
                trigger="link_existing",
            )
        return existing

    try:
        create_kwargs: dict[str, Any] = {
            "candidate": candidate,
            "job": job,
            "stage": CandidateJobStage.MATCHED,
            "source": link_source,
        }
        if candidate_coordinator_id is not _COORDINATOR_NOT_PROVIDED:
            create_kwargs["candidate_coordinator_id"] = candidate_coordinator_id
        create_kwargs["queue_score"] = dispatch_ats
        return create_and_queue_new_job_link(**create_kwargs)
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
        if link and dispatch_ats and link.ats_score is None:
            dispatch_compute_job_link_ats_score(
                link.pk,
                trigger="link_integrity_recovery",
            )
        return link


def sync_recruiter_job_links(
    *,
    user,
    candidate: Candidate,
    job_description_ids: list[int] | None = None,
    job_links: list[dict] | None = None,
    company_id: Optional[str] = None,
    link_source: CandidateJobLinkSource = CandidateJobLinkSource.MANUAL,
    dispatch_ats: bool = True,
) -> None:
    """
    Set recruiter-selected job links to exactly the provided jobs.

    ``job_links`` entries: ``{job_description_id, candidate_coordinator_id?}``.
    When ``candidate_coordinator_id`` is omitted, existing coordinator values are
    preserved on update. Legacy ``job_description_ids`` preserves coordinators too.
    """
    from apps.jobs import selectors as job_selectors

    if job_links is not None:
        specs: list[dict] = []
        for raw in job_links:
            jid = int(raw["job_description_id"])
            spec: dict[str, Any] = {"job_description_id": jid}
            if "candidate_coordinator_id" in raw:
                spec["candidate_coordinator_id"] = raw.get("candidate_coordinator_id")
            specs.append(spec)
    elif job_description_ids is not None:
        specs = [{"job_description_id": jid} for jid in job_description_ids]
    else:
        return

    ids = list(dict.fromkeys(spec["job_description_id"] for spec in specs))
    coordinator_by_job: dict[int, Any] = {}
    for spec in specs:
        jid = spec["job_description_id"]
        if "candidate_coordinator_id" in spec:
            coordinator_by_job[jid] = spec["candidate_coordinator_id"]
        else:
            coordinator_by_job[jid] = _COORDINATOR_NOT_PROVIDED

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
        coordinator_id = coordinator_by_job.get(jid, _COORDINATOR_NOT_PROVIDED)
        if jid in linkable_ids:
            link = link_candidate_to_job_description(
                user=user,
                candidate=candidate,
                job_description_id=jid,
                company_id=company_id,
                link_source=link_source,
                replace_other_recruiter_links=False,
                candidate_coordinator_id=coordinator_id,
                dispatch_ats=dispatch_ats,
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


def reassign_candidate_job_coordinator(
    *,
    user,
    candidate: Candidate,
    job_description_id: int,
    candidate_coordinator_id: int | None,
    company_id: Optional[str] = None,
    request=None,
) -> CandidateJobCorelation:
    """
    Update the per-job candidate coordinator on an existing active link.

    Does not alter other job links or candidate fields.
    """
    from apps.jobs import selectors as job_selectors
    from apps.companies.validators import validate_assignable_company_member
    from django.contrib.auth import get_user_model

    job = (
        job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
        .filter(pk=job_description_id)
        .first()
    )
    if job is None:
        raise ValueError("Job not found or not accessible.")

    link = CandidateJobCorelation.objects.filter(
        candidate_id=candidate.pk,
        job_description_id=job.pk,
        is_active=True,
    ).first()
    if link is None:
        raise ValueError("Candidate is not linked to this job.")

    prior_coordinator_id = link.candidate_coordinator_id
    if candidate_coordinator_id is not None:
        assignee = get_user_model().objects.filter(pk=candidate_coordinator_id).first()
        if assignee is None:
            raise ValueError("Invalid coordinator.")
        from rest_framework import serializers as drf_serializers

        try:
            validated = validate_assignable_company_member(
                assignee=assignee,
                request=request,
                field_label="Candidate coordinator",
            )
        except drf_serializers.ValidationError as exc:
            detail = exc.detail
            message = detail[0] if isinstance(detail, list) else str(detail)
            raise ValueError(str(message)) from exc
        link.candidate_coordinator_id = validated.pk if validated else None
    else:
        link.candidate_coordinator_id = None

    new_coordinator_id = link.candidate_coordinator_id
    if prior_coordinator_id != new_coordinator_id:
        link.save(update_fields=["candidate_coordinator", "updated_at"])
        from apps.jobs.services.job_activity import touch_job_last_activity

        touch_job_last_activity(job.pk)
    return link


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
    from apps.jobs.services.job_activity import touch_job_last_activity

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

    shortlist_changed = False
    if link:
        if link.stage != CandidateJobStage.WITHDRAWN:
            link.stage = CandidateJobStage.WITHDRAWN
            link.save(update_fields=["stage", "updated_at"])
            shortlist_changed = True
    else:
        try:
            CandidateJobCorelation.objects.create(
                candidate=candidate,
                job_description=visible_job,
                lead_id=visible_job.lead_id,
                stage=CandidateJobStage.WITHDRAWN,
                source=CandidateJobLinkSource.BEST_MATCH,
            )
            shortlist_changed = True
        except IntegrityError:
            link = CandidateJobCorelation.objects.filter(
                candidate_id=candidate.pk,
                job_description_id=visible_job.pk,
                is_active=True,
            ).first()
            if link and link.stage != CandidateJobStage.WITHDRAWN:
                link.stage = CandidateJobStage.WITHDRAWN
                link.save(update_fields=["stage", "updated_at"])
                shortlist_changed = True

    if shortlist_changed:
        touch_job_last_activity(visible_job.pk)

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

_EXPORT_LINK_PREFETCH = Prefetch(
    "job_description_links",
    queryset=(
        CandidateJobCorelation.objects.filter(
            is_active=True,
            source__in=(
                CandidateJobLinkSource.MANUAL,
                CandidateJobLinkSource.IMPORT,
            ),
        )
        .exclude(stage=CandidateJobStage.WITHDRAWN)
        .select_related("candidate_coordinator")
        .order_by("job_description_id")
    ),
    to_attr="export_linked_postings",
)


def _format_coordinator_export_label(*, user=None, coord_id=None, first_name=None, last_name=None, email=None) -> str:
    """Human-readable coordinator label for CSV — name, then email, never user id."""
    if user is None and not coord_id:
        return "Unassigned"
    if user is not None:
        first_name = user.first_name
        last_name = user.last_name
        email = user.email
    name = f"{first_name or ''} {last_name or ''}".strip()
    if name:
        return name
    normalized_email = (email or "").strip()
    if normalized_email:
        return normalized_email
    return "Unassigned"


def _export_candidate_coordinator_cell(candidate: Candidate) -> str:
    """
    Job-scoped export (``best_match_job`` annotations) → single coordinator cell.
    Otherwise join per linked posting with ``; `` (same ordering as detail API).
    """
    if hasattr(candidate, "job_link_coordinator_id"):
        return _format_coordinator_export_label(
            coord_id=candidate.job_link_coordinator_id,
            first_name=getattr(candidate, "job_link_coordinator_first_name", None),
            last_name=getattr(candidate, "job_link_coordinator_last_name", None),
            email=getattr(candidate, "job_link_coordinator_email", None),
        )

    links = getattr(candidate, "export_linked_postings", None) or []
    if not links:
        return ""
    return "; ".join(
        _format_coordinator_export_label(user=link.candidate_coordinator) for link in links
    )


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
        "Candidate Coordinator",
    ])

    export_qs = queryset.prefetch_related(_EXPORT_LINK_PREFETCH)
    for c in export_qs.iterator(chunk_size=500):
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
            _export_candidate_coordinator_cell(c),
        ])

    return response
