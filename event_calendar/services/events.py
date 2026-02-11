from django.db import transaction

from event_calendar.models import CalendarEvent
from event_calendar.choices import EventEntityType

from .recipients import recipients_sync
from core.file_service import attachments_append


class CalendarEventServiceError(Exception):
    """Business-level error for calendar event operations."""
    pass


def _validate_target(*, lead, candidate, target_type):
    """
    Ensure exactly one target is set and matches target_type.
    """

    if (lead is None and candidate is None) or (lead and candidate):
        raise CalendarEventServiceError(
            "Exactly one of `lead` or `candidate` must be provided."
        )

    if target_type == EventEntityType.LEAD and not lead:
        raise CalendarEventServiceError(
            "target_type=LEAD requires `lead` to be set."
        )

    if target_type == EventEntityType.CANDIDATE and not candidate:
        raise CalendarEventServiceError(
            "target_type=CANDIDATE requires `candidate` to be set."
        )


@transaction.atomic
def calendar_event_create(*, created_by, data: dict) -> CalendarEvent:
    """
    Create calendar event with recipients & attachments in a single transaction.
    """

    if not data:
        raise CalendarEventServiceError("No data provided to create event.")

    recipients = data.pop("recipients", [])
    attachments = data.pop("attachments", [])

    _validate_target(
        lead=data.get("lead"),
        candidate=data.get("candidate"),
        target_type=data.get("target_type"),
    )

    event = CalendarEvent.objects.create(
        created_by=created_by,
        **data
    )

    if recipients:
        recipients_sync(event=event, recipients=recipients)

    if attachments:
        attachments_append(event=event, attachments=attachments)

    return event


@transaction.atomic
def calendar_event_update(*, instance: CalendarEvent, data: dict) -> CalendarEvent:
    """
    Update calendar event safely with validation.
    """

    if not data:
        raise CalendarEventServiceError("No data provided to update event.")

    recipients = data.pop("recipients", None)
    attachments = data.pop("attachments", None)

    lead = data.get("lead", instance.lead)
    candidate = data.get("candidate", instance.candidate)
    target_type = data.get("target_type", instance.target_type)

    _validate_target(
        lead=lead,
        candidate=candidate,
        target_type=target_type,
    )

    for attr, value in data.items():
        setattr(instance, attr, value)

    instance.save()

    if recipients is not None:
        recipients_sync(event=instance, recipients=recipients)

    if attachments is not None:
        attachments_append(event=instance, attachments=attachments)

    return instance
