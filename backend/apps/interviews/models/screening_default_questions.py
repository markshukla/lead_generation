"""
Screening Default Questions Model
=================================
Saved default screening questions for one job and interview round. They pre-fill
the screening table for candidates who have not been screened in that round yet.
"""

from django.conf import settings
from django.db import models

from core.models import BaseModel


class ScreeningDefaultQuestions(BaseModel):
    """Default question list for a (job, interview round) pair."""

    job = models.ForeignKey(
        "jobs.JobDescription",
        on_delete=models.CASCADE,
        related_name="screening_default_questions",
        help_text="Job these default questions belong to.",
    )
    interview_round = models.CharField(
        max_length=50,
        help_text="Interview round the questions are for, e.g. Recruiter.",
    )
    questions = models.JSONField(
        default=list,
        blank=True,
        help_text="Ordered list of question texts.",
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
        help_text="User who last saved these default questions.",
    )

    class Meta:
        db_table = "interview_screening_default_questions"
        ordering = ["job_id", "interview_round"]
        constraints = [
            models.UniqueConstraint(
                fields=["job", "interview_round"],
                name="uq_screening_defaults_job_round",
            ),
        ]

    def __str__(self) -> str:
        return f"Screening defaults job={self.job_id} round={self.interview_round}"
