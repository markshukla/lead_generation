"""
Centralized candidate pipeline status (Candidate.status).

Maps workflow-specific states (interview QnA, per-job stage, API updates) onto the
canonical Candidate.status field. All recruitment surfaces should go through
``sync_candidate_pipeline_status`` so the candidate row stays the single source of truth.
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from django.db import transaction

from apps.candidates.choices import CandidateStatus
from apps.interviews.choices import InterviewRound, InterviewStage, InterviewStatus

if TYPE_CHECKING:
    from apps.candidates.models import Candidate
    from apps.interviews.models import InterviewQnA

logger = logging.getLogger(__name__)


def sync_candidate_pipeline_status(
    *,
    candidate: Candidate,
    target_status: str,
    source: str,
) -> Candidate:
    """
    Set ``candidate.status`` when it changes (idempotent; no recursive hooks).

    ``target_status`` must be a :class:`CandidateStatus` value.
    ``source`` is for logs only (e.g. ``interview_qna``, ``candidate_profile``).
    """
    if target_status not in CandidateStatus.values:
        raise ValueError(f"Invalid candidate status: {target_status!r}")
    if candidate.status == target_status:
        return candidate
    candidate.status = target_status
    candidate.save(update_fields=["status"])
    logger.info(
        "pipeline status sync candidate_id=%s status=%s source=%s",
        candidate.pk,
        target_status,
        source,
    )
    return candidate


def _answer_stages(qna: InterviewQnA) -> list[str]:
    out: list[str] = []
    for item in qna.candidate_answer or []:
        if not isinstance(item, dict):
            continue
        s = item.get("stage")
        if s:
            out.append(str(s).strip().lower())
    return out


def resolve_candidate_status_from_interview_qna(qna: InterviewQnA) -> str | None:
    """
    Derive ``Candidate.status`` from interview session header + per-question stages.

    Precedence: rejection, then terminal positives (hired, offer), then header mapping,
    then per-question pipeline stages. ``scheduled`` alone does not change global status.
    """
    ist = (qna.interview_status or "").strip().lower()
    stages = _answer_stages(qna)
    st_set = set(stages)

    if ist == InterviewStatus.REJECTED.value or InterviewStatus.REJECTED.value in st_set:
        return CandidateStatus.REJECTED

    if InterviewStage.HIRED.value in st_set:
        return CandidateStatus.HIRED
    if InterviewStage.OFFER.value in st_set:
        return CandidateStatus.OFFER

    if ist == InterviewStatus.SELECTED.value:
        return CandidateStatus.SHORTLISTED
    if InterviewStage.SHORTLISTED.value in st_set:
        return CandidateStatus.SHORTLISTED

    if ist == InterviewStatus.COMPLETED.value:
        rnd = (qna.interview_round or "").strip().upper()
        if rnd == InterviewRound.L2.value:
            return CandidateStatus.INTERVIEW_L2
        return CandidateStatus.INTERVIEW_L1
    if InterviewStage.INTERVIEW_L2.value in st_set:
        return CandidateStatus.INTERVIEW_L2
    if InterviewStage.INTERVIEW_L1.value in st_set:
        return CandidateStatus.INTERVIEW_L1

    return None


@transaction.atomic
def apply_candidate_status_from_interview_qna(qna: InterviewQnA) -> Candidate | None:
    """
    After InterviewQnA create/update, align Candidate.status when rules yield a value.

    Loads the candidate row with ``select_for_update`` inside the surrounding transaction.
    """
    from apps.candidates.models import Candidate

    target = resolve_candidate_status_from_interview_qna(qna)
    if target is None:
        return None

    candidate = Candidate.objects.select_for_update().get(pk=qna.candidate_id)
    updated = sync_candidate_pipeline_status(
        candidate=candidate,
        target_status=target,
        source="interview_qna",
    )
    if target == CandidateStatus.SHORTLISTED and qna.job_id:
        from apps.candidates.services.candidate_service import restore_job_shortlist_membership

        restore_job_shortlist_membership(candidate=updated, job=qna.job)
    if qna.job_id:
        from apps.jobs.services.job_activity import touch_job_last_activity

        touch_job_last_activity(qna.job_id)
    qna.candidate = updated
    return updated
