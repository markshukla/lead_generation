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


def dispatch_compute_job_link_ats_score(link_id: int, trigger: str = "link_created") -> None:
    """Safely dispatch single job link ATS calculation after transaction commit."""
    from apps.candidates.tasks import compute_job_link_ats_score_task
    from django.db import transaction

    def _dispatch():
        try:
            compute_job_link_ats_score_task.delay(link_id, trigger=trigger)
        except Exception as exc:
            logger.warning(
                "failed_to_dispatch_job_link_ats_score link_id=%s error=%s",
                link_id,
                exc,
            )

    transaction.on_commit(_dispatch)


def dispatch_refresh_candidate_job_scores(candidate_id: int, trigger: str = "candidate_update") -> None:
    """Safely dispatch candidate multi-job ATS score refresh after transaction commit."""
    from apps.candidates.tasks import compute_candidate_all_job_scores_task
    from django.db import transaction

    def _dispatch():
        try:
            compute_candidate_all_job_scores_task.delay(candidate_id, trigger=trigger)
        except Exception as exc:
            logger.warning(
                "failed_to_dispatch_candidate_job_scores candidate_id=%s error=%s",
                candidate_id,
                exc,
            )

    transaction.on_commit(_dispatch)


def dispatch_refresh_job_candidate_scores(job_id: int, trigger: str = "job_update") -> None:
    """Safely dispatch job all candidate ATS score refresh after transaction commit."""
    from apps.candidates.tasks import compute_job_all_candidate_scores_task
    from django.db import transaction

    def _dispatch():
        try:
            compute_job_all_candidate_scores_task.delay(job_id, trigger=trigger)
        except Exception as exc:
            logger.warning(
                "failed_to_dispatch_job_candidate_scores job_id=%s error=%s",
                job_id,
                exc,
            )

    transaction.on_commit(_dispatch)


def create_and_queue_new_job_link(
    *,
    candidate: Candidate,
    job: JobDescription,
    stage: str,
    source: str,
    candidate_coordinator_id: int | None = None,
    sync_score: bool = False,
    queue_score: bool = True,
) -> CandidateJobCorelation:
    """
    Create a CandidateJobCorelation row immediately and queue ATS scoring asynchronously.
    """
    if sync_score:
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

    link = CandidateJobCorelation.objects.create(
        candidate=candidate,
        job_description=job,
        lead_id=job.lead_id,
        stage=stage,
        source=source,
        candidate_coordinator_id=candidate_coordinator_id,
        ats_score=None,
        ats_feedback={},
    )
    if queue_score:
        dispatch_compute_job_link_ats_score(link.pk, trigger="new_job_link")
    return link


def score_and_persist_new_job_link(
    *,
    candidate: Candidate,
    job: JobDescription,
    stage: str,
    source: str,
    candidate_coordinator_id: int | None = None,
    sync_score: bool = False,
) -> CandidateJobCorelation:
    return create_and_queue_new_job_link(
        candidate=candidate,
        job=job,
        stage=stage,
        source=source,
        candidate_coordinator_id=candidate_coordinator_id,
        sync_score=sync_score,
    )

