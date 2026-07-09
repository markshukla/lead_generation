"""
Note Model
==========
A note attached to exactly one Lead, Candidate, or JobDescription (enforced by DB constraint).
"""

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.models import BaseModel


class Note(BaseModel):
    """
    Freeform text note linked to a Lead, Candidate, or JobDescription.
    Exactly one of `lead`, `candidate`, or `job_description` must be set.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notes",
        help_text="The user who authored this note.",
    )
    lead = models.ForeignKey(
        "leads.Lead",
        on_delete=models.CASCADE,
        related_name="lead_notes",
        related_query_name="lead_note",
        null=True, blank=True,
        help_text="The lead this note is attached to (if applicable).",
    )
    candidate = models.ForeignKey(
        "candidates.Candidate",
        on_delete=models.CASCADE,
        related_name="candidate_notes",
        related_query_name="candidate_note",
        null=True, blank=True,
        help_text="The candidate this note is attached to (if applicable).",
    )
    job_description = models.ForeignKey(
        "jobs.JobDescription",
        on_delete=models.CASCADE,
        related_name="notes",
        null=True,
        blank=True,
        help_text="The job posting this note is attached to (if applicable).",
    )
    note = models.TextField(help_text="The actual text content of the note.")

    class Meta:
        db_table = "notes"
        ordering = ["-created_at"]
        constraints = [
            models.CheckConstraint(
                check=(
                    Q(lead__isnull=False, candidate__isnull=True, job_description__isnull=True)
                    | Q(lead__isnull=True, candidate__isnull=False, job_description__isnull=True)
                    | Q(lead__isnull=True, candidate__isnull=True, job_description__isnull=False)
                ),
                name="ck_notes_exactly_one_target",
            ),
        ]
        indexes = [
            models.Index(fields=["user", "-created_at"], name="note_user_created_idx"),
            models.Index(fields=["lead", "-created_at"], name="note_lead_created_idx"),
            models.Index(fields=["candidate", "-created_at"], name="note_cand_created_idx"),
            models.Index(fields=["job_description", "-created_at"], name="note_job_created_idx"),
        ]

    def __str__(self) -> str:
        if self.lead_id:
            target = f"Lead #{self.lead_id}"
        elif self.candidate_id:
            target = f"Candidate #{self.candidate_id}"
        elif self.job_description_id:
            target = f"Job #{self.job_description_id}"
        else:
            target = "Unknown"
        return f"Note by {self.user_id} on {target}"
