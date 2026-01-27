from rest_framework import serializers
from communication.models import EmailLog
from leads.serializers import LeadListSerializer 
from authentication.serializers import UserSerializer
from core.enums import EmailStatusChoice
from communication.utils import extract_recipients  
from communication.models import LinkedInRawData


class EmailLogSerializer(serializers.ModelSerializer):
    """
    Complete EmailLog serializer matching updated model.
    Supports all new fields + workflow status.
    """
    lead = LeadListSerializer(read_only=True)
    user = UserSerializer(read_only=True)

    workflow_status = serializers.SerializerMethodField()
    recipients_list = serializers.SerializerMethodField()
    has_attachments = serializers.SerializerMethodField()
    
    class Meta:
        model = EmailLog
        fields = [
            'id', 'lead', 'user', 'message_id', 'subject', 'sender',
            'recipient', 'recipients_list', 'cc', 'bcc', 'direction',
            'sent_at', 'body_text', 'attachments',
            'email_status', 'remark', 'ip_address', 'ip_country', 'ip_region', 'ip_city', 'ip_postal_code', 'ip_latitude', 'ip_longitude', 'ip_timezone', 'location',
            'workflow_status', 'has_attachments', 'created_at', 'updated_at'
        ]
        read_only_fields = [
            'id', 'message_id', 'sent_at', 'created_at', 'updated_at',
            'ip_country', 'ip_region', 'ip_city', 'ip_postal_code',
            'ip_latitude', 'ip_longitude', 'ip_timezone'
        ]

    def update(self, instance, validated_data):
        """Allow updating `email_status`, and `remark` via API."""
        instance.email_status = validated_data.get('email_status', instance.email_status)
        instance.remark = validated_data.get('remark', instance.remark)
        instance.save()
        return instance

    def get_workflow_status(self, obj):
        """Readable workflow status"""
        if obj.email_status is None or obj.email_status == EmailStatusChoice.UNREVIEWED:
            return "📥 Unreviewed"
        elif obj.email_status == EmailStatusChoice.NOT_ACTIONED:
            return "⚡ Needs Action"
        elif obj.email_status == EmailStatusChoice.ACTIONED:
            return "✅ Completed"
        return "Unknown"
    
    def get_recipients_list(self, obj):
        """Clean recipient list using helper function"""
        if not obj.recipient:
            return []

        # Split comma-separated string into list
        recipients_raw = [r.strip() for r in obj.recipient.split(",") if r.strip()]

        # Use helper to normalize
        return extract_recipients(recipients_raw)
    
    def get_has_attachments(self, obj):
        """Check for attachments"""
        return obj.has_attachments()

class EmailLogListSerializer(serializers.ModelSerializer):
    """Optimized for listing (performance)"""
    lead_name = serializers.CharField(source='lead.company_name', allow_null=True, read_only=True)
    recruiter_name = serializers.CharField(source='user.username', allow_null=True, read_only=True)
    
    class Meta:
        model = EmailLog
        fields = [
            'id', 'lead_name', 'recruiter_name', 'subject', 'sender',
            'email_status', 'sent_at', 'direction'
        ]
        read_only_fields = fields




class LinkedInRawDataListSerializer(serializers.ModelSerializer):
    columns = serializers.SerializerMethodField()
    row = serializers.SerializerMethodField()

    class Meta:
        model = LinkedInRawData
        fields = ("id", "columns", "row")

    def get_columns(self, obj):
        if isinstance(obj.data, dict):
            return list(obj.data.keys())
        return []

    def get_row(self, obj):
        if isinstance(obj.data, dict):
            return obj.data
        return {}


class LinkedInRawDataWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = LinkedInRawData
        fields = ("source_email_log", "data")


class LinkedInRawDataDetailSerializer(serializers.ModelSerializer):
    class Meta:
        model = LinkedInRawData
        fields = ("id", "data", "created_at")