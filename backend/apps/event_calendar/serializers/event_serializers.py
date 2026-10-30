"""
Event Calendar Serializers
==========================
"""

from rest_framework import serializers

from apps.candidates import selectors as candidate_selectors
from apps.companies import selectors as company_selectors
from apps.leads import selectors as lead_selectors
from apps.event_calendar.models import (
    CalendarEvent,
    CalendarEventRecipient,
    CalendarEventAttachment,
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
            "client",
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

        request = self.context.get("request")
        user = getattr(request, "user", None) if request else None
        company_id = request.headers.get("X-Company-Id") if request else None
        if user is None or not user.is_authenticated:
            raise serializers.ValidationError("Authentication required.")

        lead = attrs.get("client", getattr(self.instance, "client", None))
        if lead is not None:
            if not lead_selectors.get_lead_queryset(user=user).filter(pk=lead.pk).exists():
                raise serializers.ValidationError({"lead": ["You do not have access to this client."]})
            if company_id and not company_selectors.get_active_membership(user=lead.owner, company_id=str(company_id)):
                raise serializers.ValidationError({"lead": ["Client does not belong to the requested company context."]})

        candidate = attrs.get("candidate", getattr(self.instance, "candidate", None))
        if candidate is not None:
            if not candidate_selectors.get_candidate_visibility_queryset(
                user=user,
                company_id=company_id,
            ).filter(pk=candidate.pk).exists():
                raise serializers.ValidationError({"candidate": ["You do not have access to this candidate."]})
        return attrs
