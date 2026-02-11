from django.conf import settings
from django.db import models
from django.db.models import Q, F

from core.models import BaseModel
from leads.models import Lead
from candidates.models import Candidate
from .choices import EventEntityType, RecipientType


class CalendarEvent(BaseModel):
    """
    Calendar / communication event.
    Exactly ONE of Lead or Candidate must be set.
    """

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="calendar_events_created",
    )

    entity_type = models.CharField(
        max_length=20,
        choices=EventEntityType.choices,
        default=EventEntityType.LEAD,
    )

    lead = models.ForeignKey(
        Lead,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="calendar_events",
    )

    candidate = models.ForeignKey(
        Candidate,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="calendar_events",
    )

    subject = models.CharField(max_length=255)
    description = models.TextField(blank=True)

    start_at = models.DateTimeField()
    end_at = models.DateTimeField()

    additional_info = models.JSONField(null=True, blank=True)

    class Meta:
        db_table = "calendar_event"
        ordering = ["-start_at"]

        constraints = [
            # Exactly one FK must be set
            models.CheckConstraint(
                check=(
                    (Q(lead__isnull=False) & Q(candidate__isnull=True)) |
                    (Q(lead__isnull=True) & Q(candidate__isnull=False))
                ),
                name="ck_calendar_event_exactly_one_target",
            ),

           # Django 4.2 uses `check=`, `condition=` is for Django 5+
            models.CheckConstraint(
                check=(
                    (Q(entity_type=EventEntityType.LEAD) &
                     Q(lead__isnull=False) & Q(candidate__isnull=True)) |
                    (Q(entity_type=EventEntityType.CANDIDATE) &
                     Q(lead__isnull=True) & Q(candidate__isnull=False))
                ),
                name="ck_calendar_event_entity_type_matches",
            ),

            # Django 4.2 uses `check=`, `condition=` is for Django 5+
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

    def __str__(self):
        return self.subject



class CalendarEventRecipient(BaseModel):
    """
    TO / CC recipients.
    Supports internal users and external emails.
    """

    event = models.ForeignKey(
        CalendarEvent,
        on_delete=models.CASCADE,
        related_name="recipients",
    )

    recipient_type = models.CharField(
        max_length=5,
        choices=RecipientType.choices,
    )

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="calendar_event_recipients",
    )

    email = models.EmailField(null=True, blank=True)

    class Meta:
        db_table = "calendar_event_recipient"

        constraints = [
            models.CheckConstraint(
                check=(
                    (Q(user__isnull=False) & Q(email__isnull=True)) |
                    (Q(user__isnull=True) & Q(email__isnull=False))
                ),
                name="ck_calendar_event_recipient_one_identity",
            )
        ]

        indexes = [
            models.Index(fields=["event", "recipient_type"]),
            models.Index(fields=["user"]),
            models.Index(fields=["email"]),
        ]

    def __str__(self):
        return f"{self.recipient_type}: {self.email or self.user_id}"




class CalendarEventAttachment(BaseModel):
    """
    Attachments stored as URLs (S3, CDN, etc.)
    """

    event = models.ForeignKey(
        CalendarEvent,
        on_delete=models.CASCADE,
        related_name="attachments",
    )

    file = models.URLField(max_length=1024)
    original_name = models.CharField(max_length=255, blank=True)
    content_type = models.CharField(max_length=100, blank=True)
    size_bytes = models.BigIntegerField(null=True, blank=True)

    class Meta:
        db_table = "calendar_event_attachment"
        indexes = [
            models.Index(fields=["event"]),
        ]

    def __str__(self):
        return self.original_name or self.file
