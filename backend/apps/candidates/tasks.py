"""
Celery background tasks for candidates module — asynchronous ATS scoring and batch processing.
"""

from __future__ import annotations

import logging
from celery import shared_task

logger = logging.getLogger(__name__)


@shared_task(bind=True, max_retries=3, default_retry_delay=5, ignore_result=True)
def compute_job_link_ats_score_task(self, link_id: int, trigger: str = "async_job_link"):
    """
    Compute and persist ATS score for a specific CandidateJobCorelation row.
    """
    from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
    from apps.candidates.ats.manager import persist_job_link_ats_score
    from apps.candidates.choices import CandidateJobStage

    try:
        link = (
            CandidateJobCorelation.objects.filter(pk=link_id, is_active=True)
            .exclude(stage=CandidateJobStage.WITHDRAWN)
            .select_related("candidate", "job_description")
            .first()
        )
        if not link:
            logger.info("compute_job_link_ats_score_task link_not_found_or_inactive link_id=%s", link_id)
            return None

        candidate = link.candidate
        job = link.job_description
        if not candidate or not job:
            logger.warning("compute_job_link_ats_score_task missing_candidate_or_job link_id=%s", link_id)
            return None

        persist_job_link_ats_score(link, candidate=candidate, job=job, trigger=trigger)
        logger.info(
            "compute_job_link_ats_score_task_success link_id=%s candidate_id=%s job_id=%s ats_score=%s",
            link_id,
            candidate.pk,
            job.pk,
            link.ats_score,
        )
        return {
            "link_id": link_id,
            "candidate_id": candidate.pk,
            "job_id": job.pk,
            "ats_score": float(link.ats_score) if link.ats_score is not None else None,
        }
    except Exception as exc:
        logger.exception("compute_job_link_ats_score_task_failed link_id=%s error=%s", link_id, exc)
        raise self.retry(exc=exc)


@shared_task(bind=True, max_retries=3, default_retry_delay=5, ignore_result=True)
def compute_candidate_all_job_scores_task(self, candidate_id: int, trigger: str = "async_candidate_update"):
    """
    Refresh ATS scores for all active job links of a candidate.
    """
    from apps.candidates.models import Candidate
    from apps.candidates.ats.manager import refresh_active_job_link_scores_for_candidate

    try:
        candidate = Candidate.objects.filter(pk=candidate_id, is_active=True).first()
        if not candidate:
            logger.info("compute_candidate_all_job_scores_task candidate_not_found candidate_id=%s", candidate_id)
            return 0
        updated = refresh_active_job_link_scores_for_candidate(candidate, trigger=trigger)
        logger.info(
            "compute_candidate_all_job_scores_task_success candidate_id=%s updated_links=%s",
            candidate_id,
            updated,
        )
        return {"candidate_id": candidate_id, "updated": updated}
    except Exception as exc:
        logger.exception("compute_candidate_all_job_scores_task_failed candidate_id=%s error=%s", candidate_id, exc)
        raise self.retry(exc=exc)


@shared_task(bind=True, max_retries=3, default_retry_delay=5, ignore_result=True)
def compute_job_all_candidate_scores_task(self, job_id: int, trigger: str = "async_job_update"):
    """
    Refresh ATS scores for all active candidates linked to a job.
    """
    from apps.jobs.models import JobDescription
    from apps.candidates.ats.manager import refresh_active_job_link_scores_for_job

    try:
        job = JobDescription.objects.filter(pk=job_id, is_active=True).first()
        if not job:
            logger.info("compute_job_all_candidate_scores_task job_not_found job_id=%s", job_id)
            return 0
        updated = refresh_active_job_link_scores_for_job(job, trigger=trigger)
        logger.info(
            "compute_job_all_candidate_scores_task_success job_id=%s updated_candidates=%s",
            job_id,
            updated,
        )
        return {"job_id": job_id, "updated": updated}
    except Exception as exc:
        logger.exception("compute_job_all_candidate_scores_task_failed job_id=%s error=%s", job_id, exc)
        raise self.retry(exc=exc)


@shared_task(bind=True, max_retries=3, default_retry_delay=5, ignore_result=True)
def refresh_candidate_short_summary_task(self, candidate_id: int, trigger: str = "async_candidate_update"):
    """Regenerate persisted short_summary for one candidate."""
    from apps.candidates.models import Candidate
    from apps.candidates.services.candidate_short_summary import refresh_candidate_short_summary

    try:
        candidate = Candidate.objects.filter(pk=candidate_id, is_active=True).first()
        if not candidate:
            logger.info(
                "refresh_candidate_short_summary_task candidate_not_found candidate_id=%s",
                candidate_id,
            )
            return None
        updated = refresh_candidate_short_summary(candidate)
        logger.info(
            "refresh_candidate_short_summary_task_success candidate_id=%s updated=%s trigger=%s",
            candidate_id,
            updated,
            trigger,
        )
        return {"candidate_id": candidate_id, "updated": updated}
    except Exception as exc:
        logger.exception(
            "refresh_candidate_short_summary_task_failed candidate_id=%s error=%s",
            candidate_id,
            exc,
        )
        raise self.retry(exc=exc)


@shared_task(bind=True, max_retries=3, default_retry_delay=5, ignore_result=True)
def complete_candidate_resume_ai_recovery_task(
    self,
    candidate_id: int,
    trigger: str = "deferred_ai_recovery",
):
    """Finish resume text sync when create/update deferred slow Gemini recovery."""
    from apps.candidates.models import Candidate
    from apps.candidates.ats.text_sources import complete_deferred_candidate_resume_ai_recovery

    try:
        candidate = Candidate.objects.filter(pk=candidate_id, is_active=True).first()
        if not candidate:
            logger.info(
                "complete_candidate_resume_ai_recovery_task candidate_not_found candidate_id=%s",
                candidate_id,
            )
            return None
        outcome = complete_deferred_candidate_resume_ai_recovery(candidate, trigger=trigger)
        logger.info(
            "complete_candidate_resume_ai_recovery_task_done candidate_id=%s status=%s trigger=%s",
            candidate_id,
            outcome.get("status"),
            trigger,
        )
        return {"candidate_id": candidate_id, **outcome}
    except Exception as exc:
        logger.exception(
            "complete_candidate_resume_ai_recovery_task_failed candidate_id=%s error=%s",
            candidate_id,
            exc,
        )
        raise self.retry(exc=exc)
