"""
Event Calendar Views
====================
"""

from rest_framework.exceptions import PermissionDenied
from rest_framework import serializers as drf_serializers
from rest_framework.filters import OrderingFilter
from rest_framework.viewsets import ModelViewSet

from apps.event_calendar import selectors, services
from apps.event_calendar.models import CalendarEvent
from apps.event_calendar.serializers import CalendarEventSerializer
from core.mixins import SuccessResponseEnvelopeMixin


class CalendarEventViewSet(SuccessResponseEnvelopeMixin, ModelViewSet):
    """
    CRUD ViewSet for CalendarEvent.
    Users can only access their own events.
    """

    queryset           = CalendarEvent.objects.none()
    serializer_class   = CalendarEventSerializer
    filter_backends    = [OrderingFilter]
    ordering_fields    = ["start_at", "end_at"]
    ordering           = ["-start_at"]

    def get_queryset(self):
        return selectors.get_calendar_event_queryset(user=self.request.user)

    def perform_create(self, serializer):
        try:
            instance = services.calendar_event_create(
                created_by=self.request.user,
                data=serializer.validated_data,
            )
        except services.CalendarEventServiceError as exc:
            raise drf_serializers.ValidationError({"detail": str(exc)})
        serializer.instance = instance

    def perform_update(self, serializer):
        if serializer.instance.created_by != self.request.user:
            raise PermissionDenied("You do not have permission to edit this event.")
        try:
            services.calendar_event_update(
                instance=serializer.instance,
                data=serializer.validated_data,
            )
        except services.CalendarEventServiceError as exc:
            raise drf_serializers.ValidationError({"detail": str(exc)})

    def perform_destroy(self, instance):
        if instance.created_by != self.request.user:
            raise PermissionDenied("You do not have permission to delete this event.")
        instance.delete()
