"""
Persist, refresh, and backfill ATS data.
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from apps.candidates.ats.scoring import calculate_job_match_ats_score_normalized
from apps.candidates.choices import CandidateJobStage
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation

if TYPE_CHECKING:
    from apps.candidates.models import Candidate
    from apps.jobs.models import JobDescription

logger = logging.getLogger(__name__)


def persist_job_link_ats_score(
    link: CandidateJobCorelation,
    *,
    candidate: Candidate,
    job: JobDescription,
    trigger: str = "unknown",
) -> CandidateJobCorelation:
    old_score = link.ats_score
    normalized, feedback, raw_score = calculate_job_match_ats_score_normalized(candidate, job)
    link.ats_score = normalized
    link.ats_feedback = {
        **feedback,
        "raw_score": raw_score,
        "normalized_score": float(normalized),
    }
    link.save(update_fields=["ats_score", "ats_feedback", "updated_at"])
    logger.info(
        "ats_job_score_updated candidate_id=%s job_id=%s old_score=%s new_score=%s trigger=%s",
        candidate.pk,
        job.pk,
        old_score,
        normalized,
        trigger,
    )
    return link


def refresh_active_job_link_scores_for_job(
    job: JobDescription,
    *,
    trigger: str = "job_update",
) -> int:
    links = (
        CandidateJobCorelation.objects.filter(
            job_description_id=job.pk,
            is_active=True,
        )
        .exclude(stage=CandidateJobStage.WITHDRAWN)
        .select_related("candidate")
    )
    updated = 0
    for link in links:
        candidate = link.candidate
        if candidate is None:
            continue
        persist_job_link_ats_score(
            link,
            candidate=candidate,
            job=job,
            trigger=trigger,
        )
        updated += 1
    return updated


def refresh_active_job_link_scores_for_candidate(
    candidate: Candidate,
    *,
    trigger: str = "candidate_update",
) -> int:
    links = (
        CandidateJobCorelation.objects.filter(
            candidate_id=candidate.pk,
            is_active=True,
        )
        .exclude(stage=CandidateJobStage.WITHDRAWN)
        .select_related("job_description")
    )
    updated = 0
    for link in links:
        job = link.job_description
        if job is None:
            continue
        persist_job_link_ats_score(
            link,
            candidate=candidate,
            job=job,
            trigger=trigger,
        )
        updated += 1
    return updated


def score_and_persist_new_job_link(
    *,
    candidate: Candidate,
    job: JobDescription,
    stage: str,
    source: str,
    candidate_coordinator_id: int | None = None,
) -> CandidateJobCorelation:
    normalized, feedback, raw_score = calculate_job_match_ats_score_normalized(candidate, job)
    return CandidateJobCorelation.objects.create(
        candidate=candidate,
        job_description=job,
        lead_id=job.lead_id,
        stage=stage,
        source=source,
        candidate_coordinator_id=candidate_coordinator_id,
        ats_score=normalized,
        ats_feedback={
            **feedback,
            "raw_score": raw_score,
            "normalized_score": float(normalized),
        },
    )
