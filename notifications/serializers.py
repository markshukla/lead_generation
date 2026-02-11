from rest_framework import serializers
from .models import Notification
from .choices import NotificationChannel


# -------------------------------------------------
# Notification List / Detail Serializer
# -------------------------------------------------

class NotificationListSerializer(serializers.ModelSerializer):
  
    is_read = serializers.SerializerMethodField()

    action_payload = serializers.JSONField(
        source="data",
        read_only=True
    )

    class Meta:
        model = Notification
        fields = (
            "id",
            "channel",
            "title",
            "body",
            "action_payload",
            "is_read",
            "created_at",
            "read_at",
        )
        read_only_fields = fields

    def get_is_read(self, obj) -> bool:
        return obj.read_at is not None


# -------------------------------------------------
# 2️⃣ Bulk Action Serializer 
# -------------------------------------------------
class NotificationBulkActionSerializer(serializers.Serializer):
    """
    Handles bulk operations.

    POST /notifications/bulk-action/
    {
        "ids": ["uuid1", "uuid2"]   # optional
    }

    If ids missing → apply action to ALL notifications of user
    """

    ids = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
        allow_empty=True
    )


# -------------------------------------------------
# 3️⃣ Notification Create Serializer
# -------------------------------------------------
class NotificationCreateSerializer(serializers.ModelSerializer):
    """
    Internal / Admin / Service usage only.
    Notifications normally API se create nahi hoti.
    """

    class Meta:
        model = Notification
        fields = (
            "id",
            "user",
            "channel",
            "category",
            "title",
            "body",
            "data",
            "created_at",
        )
        read_only_fields = ("id", "created_at")

    def create(self, validated_data):
        validated_data.setdefault(
            "channel",
            NotificationChannel.IN_APP
        )
        return super().create(validated_data)
