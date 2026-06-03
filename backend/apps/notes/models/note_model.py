"""
Note Model
==========
A note attached to exactly one Lead OR one Candidate (enforced by DB constraint).
"""

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.models import BaseModel


class Note(BaseModel):
    """
    Freeform text note linked to a Lead or Candidate.
    Exactly one of `lead` or `candidate` must be set.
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
    note = models.TextField(help_text="The actual text content of the note.")

    class Meta:
        db_table = "notes"
        ordering = ["-created_at"]
        constraints = [
            models.CheckConstraint(
                check=(
                    Q(lead__isnull=False, candidate__isnull=True) |
                    Q(lead__isnull=True,  candidate__isnull=False)
                ),
                name="ck_notes_exactly_one_target",
            ),
        ]
        indexes = [
            models.Index(fields=["user", "-created_at"], name="note_user_created_idx"),
            models.Index(fields=["lead", "-created_at"], name="note_lead_created_idx"),
            models.Index(fields=["candidate", "-created_at"], name="note_cand_created_idx"),
        ]

    def __str__(self) -> str:
        target = f"Lead #{self.lead_id}" if self.lead_id else f"Candidate #{self.candidate_id}"
        return f"Note by {self.user_id} on {target}"
