from rest_framework import serializers

from event_calendar.models import (
    CalendarEvent,
    CalendarEventRecipient,
    CalendarEventAttachment,
)
from event_calendar.services.events import (
    calendar_event_create,
    calendar_event_update,
    CalendarEventServiceError,
)


class CalendarEventRecipientSerializer(serializers.ModelSerializer):
    class Meta:
        model = CalendarEventRecipient
        fields = ("id", "recipient_type", "user", "email")
        read_only_fields = ("id",)


class CalendarEventAttachmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = CalendarEventAttachment
        fields = ("id", "file", "original_name", "content_type", "size_bytes")
        read_only_fields = ("id", "original_name", "content_type", "size_bytes")


class CalendarEventSerializer(serializers.ModelSerializer):
    recipients = CalendarEventRecipientSerializer(many=True, required=False)
    attachments = CalendarEventAttachmentSerializer(many=True, required=False)

    class Meta:
        model = CalendarEvent
        fields = (
            "id",
            "created_by",
            "entity_type",
            "lead",
            "candidate",
            "subject",
            "description",
            "start_at",
            "end_at",
            "additional_info",
            "recipients",
            "attachments",
        )
        read_only_fields = ("id", "created_by")

    def create(self, validated_data):
        """
        Use the calendar_event_create service to create an event.
        Automatically sets the requesting user as created_by.
        """
        user = self.context["request"].user

        try:
            return calendar_event_create(
                created_by=user,
                data=validated_data,
            )
        except CalendarEventServiceError as e:
            raise serializers.ValidationError({"detail": str(e)})

    def update(self, instance, validated_data):
        """
        Use the calendar_event_update service to update the event.
        """
        try:
            return calendar_event_update(
                instance=instance,
                data=validated_data,
            )
        except CalendarEventServiceError as e:
            raise serializers.ValidationError({"detail": str(e)})

    def validate(self, attrs):
        start = attrs.get("start_at", getattr(self.instance, "start_at", None))
        end = attrs.get("end_at", getattr(self.instance, "end_at", None))
        if start and end and start > end:
            raise serializers.ValidationError("Event start time must be before end time.")
        return attrs
