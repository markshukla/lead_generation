from django.db import transaction

from apps.event_calendar.models import CalendarEvent
from apps.event_calendar.choices import EventEntityType

from .recipient_service import recipients_sync
from core.file_service import attachments_append


class CalendarEventServiceError(Exception):
    """Business-level error for calendar event operations."""
    pass


def _validate_target(*, lead, candidate, entity_type) -> None:
    """
    Ensure exactly one target is set and matches entity_type.
    """
    if (lead is None and candidate is None) or (lead and candidate):
        raise CalendarEventServiceError(
            "Exactly one of `lead` or `candidate` must be provided."
        )

    if entity_type == EventEntityType.LEAD and not lead:
        raise CalendarEventServiceError(
            "entity_type=LEAD requires `lead` to be set."
        )

    if entity_type == EventEntityType.CANDIDATE and not candidate:
        raise CalendarEventServiceError(
            "entity_type=CANDIDATE requires `candidate` to be set."
        )


@transaction.atomic
def calendar_event_create(*, created_by, data: dict) -> CalendarEvent:
    if not data:
        raise CalendarEventServiceError("No data provided to create event.")

    recipients = data.pop("recipients", [])
    attachments = data.pop("attachments", [])

    lead = data.pop("lead", None)
    if lead is None and "client" in data:
        lead = data.pop("client")
    candidate = data.get("candidate")
    entity_type = data.get("entity_type")
    _validate_target(
        lead=lead,
        candidate=candidate,
        entity_type=entity_type,
    )

    event = CalendarEvent.objects.create(
        created_by=created_by,
        lead=lead,
        **data,
    )

    if recipients:
        recipients_sync(event=event, recipients=recipients)

    if attachments:
        attachments_append(event=event, attachments=attachments)

    return event


@transaction.atomic
def calendar_event_update(*, instance: CalendarEvent, data: dict) -> CalendarEvent:
    if not data:
        raise CalendarEventServiceError("No data provided to update event.")

    recipients = data.pop("recipients", None)
    attachments = data.pop("attachments", None)

    lead = data.pop("lead", data.pop("client", instance.lead))
    candidate = data.get("candidate", instance.candidate)
    entity_type = data.get("entity_type", instance.entity_type)

    _validate_target(
        lead=lead,
        candidate=candidate,
        entity_type=entity_type,
    )

    instance.lead = lead
    for attr, value in data.items():
        setattr(instance, attr, value)

    instance.save()

    if recipients is not None:
        recipients_sync(event=instance, recipients=recipients)

    if attachments is not None:
        attachments_append(event=instance, attachments=attachments)

    return instance
