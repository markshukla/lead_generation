"""
Screening Default Question Services
===================================
Read and save the default screening questions for a job, per interview round.
"""

from typing import Optional

from django.db import transaction

from apps.interviews import selectors
from apps.interviews.models import ScreeningDefaultQuestions


def list_screening_defaults(*, user, job_id: int, company_id: Optional[str] = None):
    """All saved default question lists for a job the user can see."""
    job = selectors.get_visible_job_or_404(user=user, job_id=job_id, company_id=company_id)
    return ScreeningDefaultQuestions.objects.filter(job=job).order_by("interview_round")


@transaction.atomic
def save_screening_defaults(
    *,
    user,
    job_id: int,
    interview_round: str,
    questions: list[str],
    company_id: Optional[str] = None,
) -> ScreeningDefaultQuestions:
    """Create or replace the default questions for one job and round."""
    job = selectors.get_visible_job_or_404(user=user, job_id=job_id, company_id=company_id)
    instance, _ = ScreeningDefaultQuestions.objects.update_or_create(
        job=job,
        interview_round=interview_round,
        defaults={
            "questions": questions,
            "updated_by": user if getattr(user, "is_authenticated", False) else None,
        },
    )
    return instance
