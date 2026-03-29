"""
Calendar Event Model
====================
Core event linking to exactly one Lead or Candidate.
"""

from django.conf import settings
from django.db import models
from django.db.models import F, Q

from core.models import BaseModel
from apps.event_calendar.choices import EventEntityType


class CalendarEvent(BaseModel):
    """
    Calendar / communication event.
    Exactly ONE of Lead or Candidate must be set (enforced by DB constraint).
    """

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="calendar_events_created",
        help_text="User who scheduled this event.",
    )
    entity_type = models.CharField(
        max_length=20,
        choices=EventEntityType.choices,
        default=EventEntityType.LEAD,
        help_text="Whether this event is for a Lead or a Candidate.",
    )
    lead = models.ForeignKey(
        "leads.Lead",
        on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name="calendar_events",
        help_text="The Lead associated with this event.",
    )
    candidate = models.ForeignKey(
        "candidates.Candidate",
        on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name="calendar_events",
        help_text="The Candidate associated with this event.",
    )
    subject     = models.CharField(max_length=255, help_text="Event title or subject.")
    description = models.TextField(blank=True, help_text="Detailed description or agenda.")
    start_at    = models.DateTimeField(help_text="Scheduled start time.")
    end_at      = models.DateTimeField(help_text="Scheduled end time.")
    additional_info = models.JSONField(null=True, blank=True, help_text="Extra metadata (e.g. meeting links).")

    class Meta:
        db_table = "calendar_event"
        ordering = ["-start_at"]
        constraints = [
            models.CheckConstraint(
                check=(
                    (Q(lead__isnull=False) & Q(candidate__isnull=True)) |
                    (Q(lead__isnull=True)  & Q(candidate__isnull=False))
                ),
                name="ck_calendar_event_exactly_one_target",
            ),
            models.CheckConstraint(
                check=(
                    (Q(entity_type=EventEntityType.LEAD)      & Q(lead__isnull=False) & Q(candidate__isnull=True)) |
                    (Q(entity_type=EventEntityType.CANDIDATE) & Q(lead__isnull=True)  & Q(candidate__isnull=False))
                ),
                name="ck_calendar_event_entity_type_matches",
            ),
            models.CheckConstraint(
                check=Q(end_at__gte=F("start_at")),
                name="ck_calendar_event_start_before_end",
            ),
        ]
        indexes = [
            models.Index(fields=["created_by", "start_at"]),
            models.Index(fields=["lead", "start_at"]),
            models.Index(fields=["candidate", "start_at"]),
            models.Index(fields=["entity_type", "start_at"]),
        ]

    @property
    def target(self):
        return self.lead or self.candidate

    def __str__(self) -> str:
        return self.subject
