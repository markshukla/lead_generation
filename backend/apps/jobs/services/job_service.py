"""
Job Service
===========
Business logic for JobDescription CRUD and retrieval.
"""

from typing import Optional

from django.db import transaction

from apps.candidates import selectors as candidate_selectors
from apps.candidates.best_job_match import (
    build_match_params,
    describe_match,
    match_params_nonempty,
)
from apps.jobs import selectors as job_selectors
from apps.jobs.models import JobDescription
from core.utils import update_instance

def get_job_stats(user, company_id: Optional[str] = None) -> dict:
    """Return aggregate counts for the Jobs Management dashboard."""
    qs = job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
    companies_count = qs.values("lead").distinct().count()
    total_jobs = qs.count()
    candidates_qs = candidate_selectors.get_candidate_queryset(user=user)
    total_applicants = candidates_qs.count()
    return {
        "companies": companies_count,
        "open_positions": total_jobs,
        "total_applicants": total_applicants,
        "total_jobs": total_jobs,
    }


@transaction.atomic
def create_job(validated_data: dict) -> JobDescription:
    return JobDescription.objects.create(**validated_data)


@transaction.atomic
def update_job(instance: JobDescription, validated_data: dict) -> JobDescription:
    return update_instance(instance, validated_data)


def best_match_counts(
    *,
    user,
    company_id: Optional[str],
    job_ids: list[int],
) -> dict:
    """
    For each authorized job ID, count candidates matching build_match_params(job).
    Missing/unauthorized IDs get count 0. Jobs with no match criteria yield 0.
    """
    if not job_ids:
        return {"counts": {}, "meta": {}}

    deduped: list[int] = []
    seen: set[int] = set()
    for jid in job_ids:
        if jid not in seen:
            seen.add(jid)
            deduped.append(jid)

    job_qs = job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
    base_cand = candidate_selectors.get_candidate_list_queryset(user=user)

    counts_out: dict[str, int] = {}
    meta_out: dict[str, dict] = {}

    for jid in deduped:
        job = job_qs.filter(pk=jid).first()
        sid = str(jid)
        if not job:
            counts_out[sid] = 0
            meta_out[sid] = {"applied": []}
            continue
        params = build_match_params(job)
        if not match_params_nonempty(params):
            counts_out[sid] = 0
            meta_out[sid] = {"applied": [], "note": "No title or experience criteria on job"}
            continue
        n = candidate_selectors.apply_candidate_filters(base_cand, params).count()
        counts_out[sid] = n
        meta_out[sid] = {"applied": describe_match(job)}

    return {"counts": counts_out, "meta": meta_out}
