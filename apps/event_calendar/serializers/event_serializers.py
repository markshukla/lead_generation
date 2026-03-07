"""
Event Calendar Serializers
==========================
"""

from rest_framework import serializers

from apps.event_calendar.models import (
    CalendarEvent,
    CalendarEventRecipient,
    CalendarEventAttachment,
)
from apps.event_calendar.services import (
    calendar_event_create,
    calendar_event_update,
    CalendarEventServiceError,
)


class CalendarEventRecipientSerializer(serializers.ModelSerializer):
    class Meta:
        model  = CalendarEventRecipient
        fields = ("id", "recipient_type", "user", "email")
        read_only_fields = ("id",)


class CalendarEventAttachmentSerializer(serializers.ModelSerializer):
    class Meta:
        model  = CalendarEventAttachment
        fields = ("id", "file", "original_name", "content_type", "size_bytes")
        read_only_fields = ("id", "original_name", "content_type", "size_bytes")


class CalendarEventSerializer(serializers.ModelSerializer):
    recipients  = CalendarEventRecipientSerializer(many=True, required=False)
    attachments = CalendarEventAttachmentSerializer(many=True, required=False)

    class Meta:
        model  = CalendarEvent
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

    def validate(self, attrs):
        start = attrs.get("start_at", getattr(self.instance, "start_at", None))
        end   = attrs.get("end_at",   getattr(self.instance, "end_at",   None))
        if start and end and start > end:
            raise serializers.ValidationError("Event start time must be before end time.")
        return attrs

    def create(self, validated_data):
        try:
            return calendar_event_create(
                created_by=self.context["request"].user,
                data=validated_data,
            )
        except CalendarEventServiceError as exc:
            raise serializers.ValidationError({"detail": str(exc)})

    def update(self, instance, validated_data):
        try:
            return calendar_event_update(instance=instance, data=validated_data)
        except CalendarEventServiceError as exc:
            raise serializers.ValidationError({"detail": str(exc)})
