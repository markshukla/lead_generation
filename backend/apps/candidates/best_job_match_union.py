"""
Combine rule-based suggested matches with explicit Candidate ↔ Job rows.

Keeps `/candidates` list/export (`best_match_job`) aligned with `/jobs`
`best-match-counts` semantics.
"""

from __future__ import annotations

from collections import defaultdict

from django.conf import settings
from django.db.models import QuerySet

from apps.candidates import selectors as candidate_selectors
from apps.candidates.best_job_match import build_match_params, match_params_nonempty
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.candidates.models.candidate_model import Candidate
from apps.candidates.choices import CandidateJobStage
from apps.jobs.models import JobDescription


def withdrawn_candidate_ids_for_job(*, job_id: int) -> set[int]:
    """Active per-job links marked withdrawn — excluded from shortlist / best-match pools."""
    return set(
        CandidateJobCorelation.objects.filter(
            job_description_id=job_id,
            stage=CandidateJobStage.WITHDRAWN,
            is_active=True,
        ).values_list("candidate_id", flat=True)
    )


def linked_candidates_by_job(*, job_ids: list[int]) -> dict[int, set[int]]:
    """
    Bulk map job_description_id → candidate pk for active CandidateJobCorelation rows.

    Caller intersects ids with recruiter-visible candidate queryset as needed.
    """
    out: defaultdict[int, set[int]] = defaultdict(set)
    if not job_ids:
        return {}

    qs = CandidateJobCorelation.objects.filter(
        job_description_id__in=job_ids,
    ).exclude(
        stage=CandidateJobStage.WITHDRAWN,
    ).values_list(
        "job_description_id", "candidate_id"
    )
    for jid, cid in qs.iterator(chunk_size=2000):
        out[int(jid)].add(int(cid))
    return dict(out)


def combined_best_match_queryset(
    list_qs: QuerySet[Candidate],
    job: JobDescription,
    *,
    query_params_after_ordering=None,
    linked_candidate_ids: set[int] | None = None,
) -> QuerySet[Candidate]:
    """
    Candidate pool for a single job:

    - always include candidates explicitly linked via CandidateJobCorelation (active rows)
    - if the job yields non-empty ``build_match_params``, also apply those rules via
      ``apply_candidate_filters`` (optional plus list/search filters)

    ``query_params_after_ordering``: request.query_params mutable copy already passed
      through OrderingFilter (used on list/export). Omit for counts/statistics endpoints.
    """
    # Linked subset (reuse precomputed ids in batch callers to avoid N subqueries).
    if linked_candidate_ids is None:
        linked_ids_sq = CandidateJobCorelation.objects.filter(
            job_description_id=job.pk,
        ).exclude(
            stage=CandidateJobStage.WITHDRAWN,
        ).values_list("candidate_id", flat=True)
        linked_qs = list_qs.filter(pk__in=linked_ids_sq)
    elif linked_candidate_ids:
        linked_qs = list_qs.filter(pk__in=linked_candidate_ids)
    else:
        linked_qs = list_qs.none()

    rule_blob = build_match_params(job)
    rules_apply = (
        getattr(settings, "ENABLE_AUTO_SHORTLIST", True)
        and match_params_nonempty(rule_blob)
    )
    if not rules_apply:
        # Auto shortlist temporarily disabled via feature flag.
        # Only explicit candidate-job links are returned when
        # ENABLE_AUTO_SHORTLIST=False.
        qs = linked_qs.distinct()
        withdrawn = withdrawn_candidate_ids_for_job(job_id=job.pk)
        if withdrawn:
            qs = qs.exclude(pk__in=withdrawn)
        if query_params_after_ordering is not None:
            user_filters = query_params_after_ordering.copy()
            for key in ("best_match_job", "ordering", "page", "page_size", "designation_fuzzy"):
                user_filters.pop(key, None)
            qs = candidate_selectors.apply_candidate_filters(qs, user_filters)
        return qs

    if query_params_after_ordering is not None:
        merged = query_params_after_ordering.copy()
        merged.pop("best_match_job", None)
    else:
        merged = {}
    for key, val in rule_blob.items():
        merged[key] = str(val)
    merged.pop("years_exp_max", None)

    match_qs = candidate_selectors.apply_candidate_filters(list_qs, merged)
    combined = (match_qs | linked_qs).distinct()
    withdrawn = withdrawn_candidate_ids_for_job(job_id=job.pk)
    if withdrawn:
        combined = combined.exclude(pk__in=withdrawn)

    if query_params_after_ordering is not None:
        user_filters = query_params_after_ordering.copy()
        for key in (
            "best_match_job",
            "ordering",
            "page",
            "page_size",
            "designation_fuzzy",
        ):
            user_filters.pop(key, None)
        for key in rule_blob:
            user_filters.pop(key, None)
        combined = candidate_selectors.apply_candidate_filters(combined, user_filters)

    return combined
