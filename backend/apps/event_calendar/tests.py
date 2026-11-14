from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from apps.candidates.models import Candidate
from apps.event_calendar.models import CalendarEvent, CalendarEventRecipient
from apps.event_calendar.services.recipient_service import recipients_sync


class CalendarRetentionTests(TestCase):
    def setUp(self):
        user_model = get_user_model()
        self.user = user_model.objects.create_user(email="calendar-retain@example.com", password="x")
        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Calendar Candidate",
            primary_email="calendar-candidate@example.com",
        )
        self.event = CalendarEvent.objects.create(
            created_by=self.user,
            entity_type="candidate",
            candidate=self.candidate,
            subject="Intro Call",
            description="Keep history",
            start_at=timezone.now(),
            end_at=timezone.now(),
        )

    def test_recipients_sync_soft_deletes_removed_recipient(self):
        keep = CalendarEventRecipient.objects.create(
            event=self.event,
            recipient_type="to",
            email="keep@example.com",
        )
        removed = CalendarEventRecipient.objects.create(
            event=self.event,
            recipient_type="cc",
            email="remove@example.com",
        )

        recipients_sync(
            event=self.event,
            recipients=[
                {
                    "id": str(keep.pk),
                    "recipient_type": "to",
                    "email": "keep@example.com",
                }
            ],
        )

        self.assertTrue(CalendarEventRecipient.objects.filter(pk=keep.pk, is_active=True).exists())
        self.assertFalse(CalendarEventRecipient.objects.filter(pk=removed.pk, is_active=True).exists())
        removed.refresh_from_db()
        self.assertFalse(removed.is_active)

    def test_event_delete_soft_deletes_event_and_recipient_rows(self):
        recipient = CalendarEventRecipient.objects.create(
            event=self.event,
            recipient_type="to",
            email="retain@example.com",
        )

        self.event.delete()

        self.event.refresh_from_db()
        recipient.refresh_from_db()
        self.assertFalse(self.event.is_active)
        self.assertFalse(recipient.is_active)
