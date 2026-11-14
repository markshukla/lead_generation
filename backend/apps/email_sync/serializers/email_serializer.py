"""
Communication Serializers
=========================
"""

from rest_framework import serializers
from drf_spectacular.utils import extend_schema_field

from apps.email_sync.models import EmailLog, LinkedInRawData
from apps.email_sync.utils import extract_recipients
from apps.leads.serializers import LeadListSerializer
from apps.authentication.serializers import UserSerializer


class EmailLogSerializer(serializers.ModelSerializer):
    # API field `client`; ORM FK remains EmailLog.lead until a schema rename ships.
    client = LeadListSerializer(source="lead", read_only=True)
    user = UserSerializer(read_only=True)
    workflow_status   = serializers.SerializerMethodField()
    recipients_list   = serializers.SerializerMethodField()
    has_attachments   = serializers.SerializerMethodField()

    class Meta:
        model  = EmailLog
        fields = [
            "id", "client", "user",
            "message_id", "subject", "sender", "recipient", "recipients_list",
            "cc", "bcc", "direction", "sent_at",
            "body_text", "attachments",
            "email_status", "remark",
            "ip_address", "ip_country", "ip_region", "ip_city",
            "ip_postal_code", "ip_latitude", "ip_longitude", "ip_timezone",
            "location", "workflow_status", "has_attachments",
            "created_at", "updated_at",
        ]
        read_only_fields = [
            "id", "message_id", "sent_at", "created_at", "updated_at",
            "ip_country", "ip_region", "ip_city", "ip_postal_code",
            "ip_latitude", "ip_longitude", "ip_timezone",
        ]

    def update(self, instance, validated_data):
        if "email_status" in validated_data:
            instance.email_status = validated_data["email_status"]
        if "remark" in validated_data:
            instance.remark = validated_data["remark"]
        instance.save()
        return instance

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_workflow_status(self, obj):
        return obj.get_email_status_display() if obj.email_status else None

    def _split_emails(self, value):
        if not value:
            return []
        return [e.strip() for e in str(value).split(",") if e.strip()]

    @extend_schema_field(serializers.ListField(child=serializers.EmailField()))
    def get_recipients_list(self, obj):
        raw = (
            self._split_emails(getattr(obj, "recipient", None)) +
            self._split_emails(getattr(obj, "cc", None)) +
            self._split_emails(getattr(obj, "bcc", None))
        )
        return extract_recipients(raw)

    @extend_schema_field(serializers.BooleanField())
    def get_has_attachments(self, obj):
        return bool(getattr(obj, "attachments", None))


class EmailLogListSerializer(serializers.ModelSerializer):
    lead_name      = serializers.SerializerMethodField()
    recruiter_name = serializers.SerializerMethodField()

    class Meta:
        model        = EmailLog
        fields       = ("id", "lead_name", "recruiter_name", "subject", "sender", "email_status", "sent_at", "direction")
        read_only_fields = fields

    def get_lead_name(self, obj):
        linked = getattr(obj, "lead", None)
        if not linked:
            return None
        return (
            getattr(linked, "company_name", None)
            or getattr(linked, "email", None)
            or str(linked)
        )

    def get_recruiter_name(self, obj):
        user = getattr(obj, "user", None)
        return getattr(user, "username", None) or getattr(user, "email", None) or str(user) if user else None


class LinkedInRawDataListSerializer(serializers.ModelSerializer):
    columns = serializers.SerializerMethodField()
    row     = serializers.SerializerMethodField()

    class Meta:
        model  = LinkedInRawData
        fields = ("id", "columns", "row")

    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_columns(self, obj):
        return list(obj.data.keys()) if isinstance(obj.data, dict) else []

    @extend_schema_field(serializers.DictField())
    def get_row(self, obj):
        return obj.data if isinstance(obj.data, dict) else {}


class LinkedInRawDataWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model  = LinkedInRawData
        fields = ("source_email_log", "data")


class LinkedInRawDataDetailSerializer(serializers.ModelSerializer):
    class Meta:
        model            = LinkedInRawData
        fields           = ("id", "data", "created_at")
        read_only_fields = ("id", "created_at")
