# notes/models.py
from django.conf import settings
from django.db import models
from django.db.models import Q

from core.models import BaseModel
from leads.models import Lead
from candidates.models import Candidate

class Note(BaseModel):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notes",
    )
    lead = models.ForeignKey(
        Lead,
        on_delete=models.CASCADE,
        related_name="lead_notes",          
        related_query_name="lead_note",     
        null=True,
        blank=True,
    )
    candidate = models.ForeignKey(
        Candidate,
        on_delete=models.CASCADE,
        related_name="candidate_notes",     
        related_query_name="candidate_note",
        null=True,
        blank=True,
    )
    note = models.TextField()

    class Meta:
        db_table = "notes"
        ordering = ["-created_at"]
        constraints = [
            models.CheckConstraint(
                condition=(
                    (Q(lead__isnull=False) & Q(candidate__isnull=True)) |
                    (Q(lead__isnull=True) & Q(candidate__isnull=False))
                ),
                name="ck_notes_exactly_one_target",
            )
        ]
