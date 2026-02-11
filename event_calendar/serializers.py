from rest_framework import serializers
from .models import (
    CalendarEvent,
    CalendarEventRecipient,
    CalendarEventAttachment,
)
from event_calendar.services import (
    calendar_event_create,
    calendar_event_update,
    CalendarEventServiceError,
)


# -------------------------
# Recipient
# -------------------------
class CalendarEventRecipientSerializer(serializers.ModelSerializer):
    class Meta:
        model = CalendarEventRecipient
        fields = ("id", "recipient_type", "user", "email")


# -------------------------
# Attachment
# -------------------------
class CalendarEventAttachmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = CalendarEventAttachment
        fields = ("id", "file", "original_name", "content_type", "size_bytes")


# -------------------------
# Event
# -------------------------
class CalendarEventSerializer(serializers.ModelSerializer):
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
            "attachments",
        )
        read_only_fields = ("created_by",)

    def create(self, validated_data):
        attachments = validated_data.pop("attachments", [])
        user = self.context["request"].user

        try:
            return calendar_event_create(
                user=user,
                event_data=validated_data,
                attachments=attachments,
            )
        except CalendarEventServiceError as e:
            raise serializers.ValidationError(str(e))

    def update(self, instance, validated_data):
        attachments = validated_data.pop("attachments", None)
        user = self.context["request"].user

        try:
            return calendar_event_update(
                event=instance,
                user=user,
                event_data=validated_data,
                attachments=attachments,
            )
        except CalendarEventServiceError as e:
            raise serializers.ValidationError(str(e))