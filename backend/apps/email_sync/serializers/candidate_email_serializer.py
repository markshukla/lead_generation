"""
Serializers for candidate-scoped email threads (DB-only, no Graph).
"""

from rest_framework import serializers

from apps.email_sync.models import EmailLog
from apps.email_sync.utils import has_attachments
from apps.email_sync.utils.email_identity import get_company_sender_display


class CandidateEmailLogSerializer(serializers.ModelSerializer):
    recipients_list = serializers.SerializerMethodField()
    has_attachments_flag = serializers.SerializerMethodField()
    company_mailbox = serializers.SerializerMethodField()
    company_sender_display = serializers.SerializerMethodField()
    counterparty_display = serializers.SerializerMethodField()
    body_paragraphs = serializers.SerializerMethodField()

    class Meta:
        model = EmailLog
        fields = [
            "id",
            "message_id",
            "subject",
            "sender",
            "recipient",
            "recipients_list",
            "cc",
            "bcc",
            "direction",
            "sent_at",
            "body_text",
            "body_paragraphs",
            "mailbox",
            "attachments",
            "has_attachments_flag",
            "company_mailbox",
            "company_sender_display",
            "counterparty_display",
        ]
        read_only_fields = fields

    def get_recipients_list(self, obj: EmailLog) -> list[str]:
        return obj.get_recipients_list()

    def get_has_attachments_flag(self, obj: EmailLog) -> bool:
        return has_attachments(obj.attachments)

    def get_company_mailbox(self, obj: EmailLog) -> str:
        return (obj.mailbox or "").strip()

    def get_company_sender_display(self, obj: EmailLog) -> str:
        return get_company_sender_display(mailbox=obj.mailbox)

    def get_counterparty_display(self, obj: EmailLog) -> str:
        cand = getattr(obj, "candidate", None)
        if cand:
            name = (getattr(cand, "full_name", None) or "").strip()
            email = (getattr(cand, "primary_email", None) or "").strip()
            if name and email:
                return f"{name} <{email}>"
            return name or email or ""
        return (obj.sender or "").strip()

    def get_body_paragraphs(self, obj: EmailLog) -> list[str]:
        text = (obj.body_text or "").strip()
        if not text:
            return []
        parts = [p.strip() for p in text.split("\n\n") if p.strip()]
        if parts:
            return parts
        return [line for line in text.splitlines() if line.strip()]
