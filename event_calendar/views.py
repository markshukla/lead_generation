from rest_framework.viewsets import ModelViewSet
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import PermissionDenied
from rest_framework.filters import OrderingFilter

from event_calendar.models import CalendarEvent
from event_calendar.serializers import CalendarEventSerializer


class CalendarEventViewSet(ModelViewSet):
    """
    ViewSet for managing Calendar Events.
    - Only allows users to access their own events.
    - Supports ordering by start_at and end_at.
    """
    serializer_class = CalendarEventSerializer
    filter_backends = [OrderingFilter]
    ordering_fields = ["start_at", "end_at"]
    ordering = ["-start_at"]

    def get_queryset(self):
        return (
            CalendarEvent.objects.filter(created_by=self.request.user)
            .select_related("created_by", "lead", "candidate")
            .prefetch_related("recipients", "attachments")
        )

    def perform_update(self, serializer):
        if serializer.instance.created_by != self.request.user:
            raise PermissionDenied("You do not have permission to edit this event.")
        serializer.save()

    def perform_destroy(self, instance):
        if instance.created_by != self.request.user:
            raise PermissionDenied("You do not have permission to delete this event.")
        instance.delete()
