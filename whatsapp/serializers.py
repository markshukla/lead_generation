from rest_framework import serializers
from whatsapp.models import WhatsAppAccount, WhatsAppMessage


class WhatsAppAccountSerializer(serializers.ModelSerializer):
    """Full account representation (read-only)."""
    class Meta:
        model = WhatsAppAccount
        fields = ["id", "name", "phone_number_id", "waba_id", "is_active", "created_at"]
        read_only_fields = fields  


class WhatsAppAccountSummarySerializer(serializers.ModelSerializer):
    """Lightweight account serializer (read-only)."""
    class Meta:
        model = WhatsAppAccount
        fields = ["id", "name", "phone_number_id"]
        read_only_fields = fields  


class WhatsAppMessageListSerializer(serializers.ModelSerializer):
    """List serializer (no raw_payload)."""
    account = WhatsAppAccountSummarySerializer(read_only=True)

    class Meta:
        model = WhatsAppMessage
        fields = [
            "id", "account", "wam_id", "phone_number",
            "message_type", "message_body", "media_url",
            "direction", "status", "provider_timestamp", "created_at",
        ]
        read_only_fields = fields  


class WhatsAppMessageDetailSerializer(serializers.ModelSerializer):
    """Detail serializer (includes raw_payload)."""
    account = WhatsAppAccountSummarySerializer(read_only=True)

    class Meta:
        model = WhatsAppMessage
        fields = [
            "id", "account", "wam_id", "phone_number",
            "message_type", "message_body", "media_url",
            "direction", "status", "raw_payload",
            "provider_timestamp", "created_at",
        ]
        read_only_fields = fields  



class WhatsAppSendSerializer(serializers.Serializer):
    """
    Input-only serializer (no business logic).
    """
    account_id = serializers.UUIDField(required=False, allow_null=True)
    to = serializers.CharField(max_length=32)
    body = serializers.CharField()
    preview_url = serializers.BooleanField(required=False, default=False)
