"""
Serializers for ConversationThread list and thread message timeline.
"""

from rest_framework import serializers

from apps.email_sync.models import ConversationThread
from apps.email_sync.serializers.candidate_email_serializer import CandidateEmailLogSerializer
from apps.email_sync.utils.email_identity import get_company_sender_display


class ConversationThreadSummarySerializer(serializers.ModelSerializer):
    preview = serializers.CharField(source="last_preview", read_only=True)
    participants_display = serializers.SerializerMethodField()

    class Meta:
        model = ConversationThread
        fields = [
            "id",
            "thread_key",
            "subject",
            "subject_normalized",
            "last_message_at",
            "preview",
            "unread_count",
            "message_count",
            "last_direction",
            "mailbox",
            "provider",
            "is_closed",
            "participants_display",
        ]
        read_only_fields = fields

    def get_participants_display(self, obj: ConversationThread) -> list[str]:
        cand = getattr(obj, "candidate", None)
        parts: list[str] = []
        company = get_company_sender_display(mailbox=obj.mailbox)
        if company:
            parts.append(company)
        if cand:
            name = (getattr(cand, "full_name", None) or "").strip()
            email = (getattr(cand, "primary_email", None) or "").strip()
            if name and email:
                parts.append(f"{name} <{email}>")
            elif name or email:
                parts.append(name or email)
        meta_parts = (obj.metadata or {}).get("participants_display")
        if isinstance(meta_parts, list):
            for p in meta_parts:
                if p and p not in parts:
                    parts.append(str(p))
        return parts


class ThreadMessageSerializer(CandidateEmailLogSerializer):
    class Meta(CandidateEmailLogSerializer.Meta):
        fields = [*CandidateEmailLogSerializer.Meta.fields, "is_read"]
