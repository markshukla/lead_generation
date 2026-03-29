
from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.event_calendar.models import CalendarEvent
from apps.event_calendar.services.notify_service import notify_calendar_event_created


@receiver(post_save, sender=CalendarEvent)
def calendar_event_post_save(sender, instance: CalendarEvent, created: bool, **kwargs):
    if not created:
        return
    transaction.on_commit(lambda: notify_calendar_event_created(instance.id))
