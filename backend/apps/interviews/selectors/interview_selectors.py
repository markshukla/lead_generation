"""
Interview Selectors
===================
Read/query helpers for interview screening data.
"""

from typing import Optional

from django.db.models import QuerySet
from rest_framework.exceptions import NotFound

from apps.candidates import selectors as candidate_selectors
from apps.candidates.best_job_match_union import combined_best_match_queryset
from apps.interviews.models import InterviewQnA
from apps.jobs import selectors as job_selectors
from apps.jobs.models import JobDescription


def get_visible_job_or_404(*, user, job_id: int, company_id: Optional[str] = None) -> JobDescription:
    """Return a job visible to the user, or raise 404."""
    job = (
        job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
        .filter(pk=job_id)
        .first()
    )
    if not job:
        raise NotFound("Job not found or not accessible.")
    return job


def get_visible_candidate_queryset(*, user, company_id: Optional[str] = None):
    """
    Reuse candidate visibility rules used by candidate list/best-match.

    ``company_id`` is accepted for symmetry with the job selector; candidate visibility is per user.
    """
    del company_id
    return candidate_selectors.get_candidate_list_queryset(user=user)


def get_best_match_candidates_for_job(
    *, user, job: JobDescription, company_id: Optional[str] = None
) -> QuerySet:
    """Return visible candidates relevant to a job using the same matching rules as jobs/candidates."""
    return combined_best_match_queryset(
        get_visible_candidate_queryset(user=user, company_id=company_id),
        job,
        query_params_after_ordering=None,
    ).order_by("full_name", "id")


def get_interview_qna_queryset(
    *,
    user,
    company_id: Optional[str] = None,
    job_id: Optional[str] = None,
    lead_id: Optional[str] = None,
    candidate_id: Optional[str] = None,
    interview_round: Optional[str] = None,
    interview_status: Optional[str] = None,
) -> QuerySet[InterviewQnA]:
    """Return InterviewQnA rows scoped by visible jobs and candidates."""
    visible_jobs = job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
    visible_candidates = get_visible_candidate_queryset(user=user)
    qs = (
        InterviewQnA.objects.select_related("candidate", "job", "lead")
        .filter(job_id__in=visible_jobs.values("id"), candidate_id__in=visible_candidates.values("id"))
    )

    if job_id:
        qs = qs.filter(job_id=job_id)
    if lead_id:
        qs = qs.filter(lead_id=lead_id)
    if candidate_id:
        qs = qs.filter(candidate_id=candidate_id)
    if interview_round:
        qs = qs.filter(interview_round=interview_round)
    if interview_status:
        qs = qs.filter(interview_status=interview_status)
    return qs.order_by("-updated_at", "-created_at")
