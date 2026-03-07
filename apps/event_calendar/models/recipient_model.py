"""
Calendar Event Recipient & Attachment Models
============================================
"""

from django.conf import settings
from django.db import models
from django.db.models import Q

from core.models import BaseModel
from apps.event_calendar.choices import RecipientType


class CalendarEventRecipient(BaseModel):
    """TO / CC recipients — either an internal user OR an external email."""

    event = models.ForeignKey(
        "event_calendar.CalendarEvent",
        on_delete=models.CASCADE,
        related_name="recipients",
        help_text="The calendar event this recipient is invited to.",
    )
    recipient_type = models.CharField(max_length=5, choices=RecipientType.choices, help_text="Is this person a TO or CC recipient?")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name="calendar_event_recipients",
        help_text="Internal user (if applicable).",
    )
    email = models.EmailField(null=True, blank=True, help_text="External email address (if not an internal user).")

    class Meta:
        db_table = "calendar_event_recipient"
        constraints = [
            models.CheckConstraint(
                check=(
                    (Q(user__isnull=False) & Q(email__isnull=True)) |
                    (Q(user__isnull=True)  & Q(email__isnull=False))
                ),
                name="ck_calendar_event_recipient_one_identity",
            ),
        ]
        indexes = [
            models.Index(fields=["event", "recipient_type"]),
            models.Index(fields=["user"]),
            models.Index(fields=["email"]),
        ]

    def __str__(self) -> str:
        return f"{self.recipient_type}: {self.email or self.user_id}"


class CalendarEventAttachment(BaseModel):
    """Attachments stored as URLs (S3, CDN, etc.)."""

    event = models.ForeignKey(
        "event_calendar.CalendarEvent",
        on_delete=models.CASCADE,
        related_name="attachments",
    )
    file          = models.URLField(max_length=1024)
    original_name = models.CharField(max_length=255, blank=True)
    content_type  = models.CharField(max_length=100, blank=True)
    size_bytes    = models.BigIntegerField(null=True, blank=True)

    class Meta:
        db_table = "calendar_event_attachment"
        indexes  = [models.Index(fields=["event"])]

    def __str__(self) -> str:
        return self.original_name or self.file
