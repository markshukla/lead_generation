"""
Event Calendar Selectors
========================
Read/query helpers for calendar events and recipients.
"""

from apps.event_calendar.models import CalendarEvent, CalendarEventRecipient


def get_calendar_event_queryset(*, user):
    """Return events created by the given user."""
    return (
        CalendarEvent.objects.filter(created_by=user)
        .select_related("created_by", "client", "candidate")
        .prefetch_related("recipients", "attachments")
    )


def get_calendar_event_by_id(*, event_id):
    """Return a calendar event with related objects loaded."""
    return (
        CalendarEvent.objects.select_related("created_by", "client", "candidate")
        .prefetch_related("recipients", "attachments")
        .filter(id=event_id)
        .first()
    )


def get_event_recipients_queryset(*, event):
    """Return recipients for an event with related user loaded."""
    return CalendarEventRecipient.objects.filter(event=event).select_related("user")
