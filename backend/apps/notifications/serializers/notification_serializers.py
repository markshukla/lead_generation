"""
Notification Serializers
========================
"""

from rest_framework import serializers

from apps.notifications.models import Notification
from apps.notifications.choices import NotificationChannel


class NotificationListSerializer(serializers.ModelSerializer):
    """Read-only serializer for list/retrieve."""

    is_read        = serializers.SerializerMethodField()
    action_payload = serializers.JSONField(source="data", read_only=True)

    class Meta:
        model  = Notification
        fields = ("id", "channel", "title", "body", "action_payload", "is_read", "created_at", "read_at")
        read_only_fields = fields

    def get_is_read(self, obj) -> bool:
        return obj.read_at is not None


class NotificationBulkActionSerializer(serializers.Serializer):
    """
    Bulk mark-read action.
    If `ids` is omitted, action applies to ALL notifications of user.
    """

    ids = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
        allow_empty=True,
    )


class NotificationCreateSerializer(serializers.ModelSerializer):
    """Internal / Admin / Service usage only."""

    class Meta:
        model  = Notification
        fields = ("id", "user", "channel", "category", "title", "body", "data", "created_at")
        read_only_fields = ("id", "created_at")

    def create(self, validated_data):
        validated_data.setdefault("channel", NotificationChannel.IN_APP)
        return super().create(validated_data)
