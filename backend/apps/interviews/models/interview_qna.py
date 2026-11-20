"""
Interview QnA Model
===================
One screening/interview session for a candidate against a specific job.
"""

from django.db import models

from apps.interviews.choices import InterviewRound, InterviewStatus
from core.models import BaseModel


class InterviewQnA(BaseModel):
    """Candidate screening/interview session scoped to a job and lead."""

    candidate = models.ForeignKey(
        "candidates.Candidate",
        on_delete=models.CASCADE,
        related_name="interview_qnas",
        related_query_name="interview_qna",
        help_text="Candidate being screened.",
    )
    job = models.ForeignKey(
        "jobs.JobDescription",
        on_delete=models.CASCADE,
        related_name="interview_qnas",
        related_query_name="interview_qna",
        help_text="Job posting this screening belongs to.",
    )
    lead = models.ForeignKey(
        "leads.Lead",
        on_delete=models.CASCADE,
        related_name="interview_qnas",
        related_query_name="interview_qna",
        help_text="Denormalized client lead for fast lead-level reporting.",
    )
    candidate_answer = models.JSONField(
        default=list,
        blank=True,
        help_text="List of screening question/answer/rating objects.",
    )
    interview_round = models.CharField(
        max_length=50,
        default=InterviewRound.HR,
        db_index=True,
        help_text="Interview round: Recruiter, HR, L1, L2, Manager, Final, or a custom round name.",
    )
    interviewer_name = models.CharField(
        max_length=150,
        blank=True,
        default="",
        help_text="Who ran this round: a team member's name or free text.",
    )
    interview_status = models.CharField(
        max_length=50,
        choices=InterviewStatus.choices,
        default=InterviewStatus.SCHEDULED,
        db_index=True,
        help_text="Interview status for this screening session.",
    )

    class Meta:
        db_table = "interview_qna"
        ordering = ["-updated_at", "-created_at"]
        indexes = [
            models.Index(fields=["job", "candidate"], name="idx_interview_qna_job_cand"),
            models.Index(fields=["lead", "candidate"], name="idx_interview_qna_lead_cand"),
            models.Index(fields=["interview_round", "interview_status"], name="idx_interview_qna_round_stat"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["candidate", "job", "interview_round"],
                name="uq_interview_qna_candidate_job_round",
            ),
        ]

    def __str__(self) -> str:
        return f"Interview QnA #{self.pk} candidate={self.candidate_id} job={self.job_id}"
