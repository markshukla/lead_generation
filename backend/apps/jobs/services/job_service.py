"""
Job Service
===========
Business logic for JobDescription CRUD and retrieval.
"""

import logging
from typing import Optional

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Max

from apps.candidates import selectors as candidate_selectors
from apps.candidates.ats.refresh import (
    job_update_affects_ats_scoring,
    refresh_active_job_link_scores_for_job,
)
from apps.candidates.ats.manager import dispatch_refresh_job_candidate_scores
from apps.candidates.best_job_match import (
    build_match_params,
    describe_match,
    match_params_nonempty,
)
from apps.candidates.best_job_match_union import combined_best_match_queryset, linked_candidates_by_job
from apps.jobs import selectors as job_selectors
from apps.jobs.models import JobDescription
from apps.jobs.services.job_lifecycle_service import (
    archive_job as _archive_job,
    purge_expired_soft_deleted_jobs as _purge_expired_soft_deleted_jobs,
    restore_archived_job,
    restore_deleted_job as _restore_deleted_job,
    soft_delete_job,
)
from apps.leads.models import Lead
from core.storage_errors import StorageConfigurationError, is_storage_configuration_error
from core.utils import update_instance

logger = logging.getLogger(__name__)

CLIENT_JOB_ID_CONFLICT_MESSAGE = "This job reference is already in use for this company."
_AUTO_ALLOCATION_MAX_RETRIES = 3


def get_job_stats(
    user,
    company_id: Optional[str] = None,
    *,
    include_applicants: bool = True,
) -> dict:
    """Return aggregate counts for the Jobs Management dashboard."""
    from django.db.models import Count

    qs = job_selectors.job_qs_active_for_user(user=user, company_id=company_id)
    job_agg = qs.aggregate(total_jobs=Count("pk"), companies=Count("lead", distinct=True))
    total_jobs = int(job_agg["total_jobs"] or 0)
    companies_count = int(job_agg["companies"] or 0)
    payload = {
        "companies": companies_count,
        "open_positions": total_jobs,
        "total_jobs": total_jobs,
    }
    if include_applicants:
        candidates_qs = candidate_selectors.get_candidate_queryset(user=user)
        payload["total_applicants"] = candidates_qs.count()
    return payload


def _lock_leads_for_client_job_id_allocation(lead: Lead) -> None:
    """
    Row-lock leads that share this client company so concurrent job creates
    serialize allocation and duplicate validation of client_job_id.
    """
    domain = (lead.company_domain or "").strip()
    if domain:
        qs = Lead.all_objects.select_for_update().filter(company_domain__iexact=domain).order_by("pk")
    elif (lead.company_name or "").strip():
        qs = Lead.all_objects.select_for_update().filter(company_name__iexact=lead.company_name.strip()).order_by("pk")
    else:
        qs = Lead.all_objects.select_for_update().filter(pk=lead.pk).order_by("pk")
    list(qs.values_list("pk", flat=True))


def allocate_client_job_id_for_lead(lead: Lead, *, _already_locked: bool = False) -> int:
    """
    Next sequential requisition number for this client company (max existing + 1).
    Respects manually entered IDs and soft-deleted rows so values stay unique
    against the database constraint.
    """
    if not _already_locked:
        _lock_leads_for_client_job_id_allocation(lead)
    qs = job_selectors.job_qs_same_client_company(lead=lead, include_deleted=True)
    current_max = qs.aggregate(m=Max("client_job_id"))["m"]
    candidate = (current_max or 0) + 1
    while qs.filter(client_job_id=candidate).exists():
        candidate += 1
    return candidate


def _is_client_job_id_unique_violation(exc: IntegrityError) -> bool:
    """Return True when IntegrityError originates from the (lead, client_job_id) unique constraint."""
    msg = str(exc).lower()
    return "client_job_id" in msg or "job_descriptions_lead_id_client_job_id" in msg


@transaction.atomic
def _create_job_in_tx(*, validated_data: dict) -> JobDescription:
    from rest_framework.exceptions import ValidationError as DRFValidationError

    data = dict(validated_data)
    lead = data["lead"]
    _lock_leads_for_client_job_id_allocation(lead)

    manual_cid = data.get("client_job_id")
    if manual_cid is None:
        data["client_job_id"] = allocate_client_job_id_for_lead(lead, _already_locked=True)
    else:
        conflict_qs = job_selectors.job_qs_same_client_company(
            lead=lead,
            include_deleted=True,
        ).filter(client_job_id=manual_cid)
        if conflict_qs.exists():
            raise DRFValidationError({"client_job_id": CLIENT_JOB_ID_CONFLICT_MESSAGE})

    # Insert DB row before uploading jd_description so failed inserts never leave untracked files.
    jd_file = data.pop("jd_description", None)
    job = JobDescription.objects.create(**data)

    if jd_file:
        job.jd_description = jd_file
        try:
            job.save(update_fields=["jd_description", "updated_at"])
        except Exception as exc:
            if is_storage_configuration_error(exc):
                raise StorageConfigurationError() from exc
            raise

    if job.jd_description:
        from apps.candidates.ats.text_sources import extract_and_persist_jd_raw_text

        try:
            extract_and_persist_jd_raw_text(job)
        except Exception:
            logger.exception("jd_raw_text_extraction_failed job_id=%s", job.pk)
    return job


def create_job(*, validated_data: dict) -> JobDescription:
    from rest_framework.exceptions import ValidationError as DRFValidationError

    is_auto = validated_data.get("client_job_id") is None
    attempts = _AUTO_ALLOCATION_MAX_RETRIES if is_auto else 1

    for attempt in range(1, attempts + 1):
        try:
            return _create_job_in_tx(validated_data=validated_data)
        except IntegrityError as exc:
            if not _is_client_job_id_unique_violation(exc):
                raise
            if is_auto and attempt < attempts:
                logger.warning(
                    "client_job_id_allocation_race_retry attempt=%s/%s lead_id=%s",
                    attempt,
                    attempts,
                    getattr(validated_data.get("lead"), "pk", None),
                )
                continue
            raise DRFValidationError({"client_job_id": CLIENT_JOB_ID_CONFLICT_MESSAGE}) from exc

    raise DRFValidationError({"client_job_id": CLIENT_JOB_ID_CONFLICT_MESSAGE})


@transaction.atomic
def update_job(instance: JobDescription, validated_data: dict) -> JobDescription:
    if not validated_data:
        return instance
    validated_data = dict(validated_data)
    prior = {field: getattr(instance, field) for field in validated_data}
    should_refresh_ats = job_update_affects_ats_scoring(instance, validated_data)
    jd_updated = "jd_description" in validated_data
    jd_cleared = jd_updated and validated_data.get("jd_description") is None
    try:
        updated = update_instance(instance, validated_data)
    except Exception as exc:
        if jd_updated and is_storage_configuration_error(exc):
            raise StorageConfigurationError() from exc
        raise
    if any(getattr(updated, field) != prior[field] for field in validated_data):
        from apps.jobs.services.job_activity import touch_job_last_activity

        touch_job_last_activity(updated.pk)
        updated.refresh_from_db()
    if jd_updated:
        from apps.candidates.ats.text_sources import clear_jd_raw_text, extract_and_persist_jd_raw_text

        if jd_cleared or not updated.jd_description:
            clear_jd_raw_text(updated)
        else:
            extract_and_persist_jd_raw_text(updated)
    if should_refresh_ats:
        dispatch_refresh_job_candidate_scores(job_id=updated.pk, trigger="job_update")
    return updated


def archive_job(*, instance: JobDescription, user) -> JobDescription:
    """Mark a job archived without touching related pipeline rows."""
    return _archive_job(instance=instance, user=user)


def restore_job(*, instance: JobDescription) -> JobDescription:
    """Clear archive metadata and return the job to default lists."""
    return restore_archived_job(instance=instance)


def delete_job(*, instance: JobDescription, user=None) -> None:
    """Soft-delete the job; JD file and related rows are preserved for restore."""
    soft_delete_job(instance=instance, user=user)


def restore_deleted_job(*, instance: JobDescription) -> JobDescription:
    """Restore a soft-deleted job and its related soft-deleted rows."""
    return _restore_deleted_job(instance=instance)


def purge_expired_soft_deleted_jobs(*, limit: Optional[int] = None) -> int:
    """Permanently delete soft-deleted jobs past configured retention."""
    return _purge_expired_soft_deleted_jobs(limit=limit)


def best_match_counts(
    *,
    user,
    company_id: Optional[str],
    job_ids: list[int],
) -> dict:
    """
    For each authorized job ID, count candidates that either match build_match_params(job)
    or have an active CandidateJobCorelation row for that job (manual / pipeline links).
    Missing/unauthorized IDs get count 0.
    """
    if not job_ids:
        return {"counts": {}, "meta": {}}

    deduped: list[int] = []
    seen: set[int] = set()
    for jid in job_ids:
        if jid not in seen:
            seen.add(jid)
            deduped.append(jid)

    job_qs = job_selectors.job_qs_active_for_user(user=user, company_id=company_id)
    jobs_by_id = {
        job.pk: job
        for job in job_qs.filter(pk__in=deduped).select_related("lead")
    }
    base_cand = candidate_selectors.get_candidate_list_queryset(user=user)
    link_map = linked_candidates_by_job(job_ids=deduped)

    counts_out: dict[str, int] = {}
    meta_out: dict[str, dict] = {}

    for jid in deduped:
        job = jobs_by_id.get(jid)
        sid = str(jid)
        if not job:
            counts_out[sid] = 0
            meta_out[sid] = {"applied": []}
            continue
        linked_ids = link_map.get(jid) or set()
        linked_kw = frozenset(linked_ids) if linked_ids else None
        rule_blob = build_match_params(job)
        rules_apply = (
            getattr(settings, "ENABLE_AUTO_SHORTLIST", True)
            and match_params_nonempty(rule_blob)
        )

        if not rules_apply:
            n = base_cand.filter(pk__in=linked_ids).count() if linked_ids else 0
        else:
            n = combined_best_match_queryset(
                base_cand,
                job,
                query_params_after_ordering=None,
                linked_candidate_ids=linked_kw,
            ).count()
        counts_out[sid] = n
        if not rules_apply:
            meta_out[sid] = {"applied": []}
            if not match_params_nonempty(rule_blob) and n == 0:
                meta_out[sid]["note"] = "No title or experience criteria on job"
        else:
            meta_out[sid] = {"applied": describe_match(job)}

    return {"counts": counts_out, "meta": meta_out}
