# whatsapp/models.py
import uuid

from django.db import models
from django.db.models import Q
from django.utils.translation import gettext_lazy as _
from django.contrib.contenttypes.fields import GenericForeignKey
from django.contrib.contenttypes.models import ContentType

from core.enums import DirectionChoice, MsgDeliveryStatus
from whatsapp.choices import WhatsAppMessageType


class WhatsAppAccount(models.Model):
    """
    One WhatsApp Cloud API sender (phone_number_id).
    Supports multi-number scaling (multiple WABA numbers).
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    name = models.CharField(max_length=100)
    phone_number_id = models.CharField(max_length=64, unique=True)  # metadata.phone_number_id
    waba_id = models.CharField(max_length=64, blank=True, default="")

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]
        indexes = [
            models.Index(fields=["is_active", "name"]),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.phone_number_id})"


class WhatsAppMessage(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    account = models.ForeignKey(
        WhatsAppAccount,
        on_delete=models.CASCADE,
        related_name="messages",
        db_index=True,
    )


    content_type = models.ForeignKey(ContentType, on_delete=models.SET_NULL, null=True, blank=True)
    object_id = models.CharField(max_length=64, null=True, blank=True)
    content_object = GenericForeignKey("content_type", "object_id")
    wam_id = models.CharField(max_length=128, blank=True, default="", db_index=True)
    phone_number = models.CharField(max_length=32, db_index=True)
    message_type = models.CharField(
        max_length=20,
        choices=WhatsAppMessageType.choices,
        default=WhatsAppMessageType.TEXT,
        db_index=True,
    )
    message_body = models.TextField(blank=True, default="")
    media_url = models.URLField(blank=True, null=True)

    direction = models.CharField(
        max_length=10,
        choices=DirectionChoice.choices,  
        default=DirectionChoice.INBOUND,
        db_index=True,
    )

    status = models.CharField(
        max_length=20,
        choices=MsgDeliveryStatus.choices, 
        null=True,
        blank=True,
        db_index=True,
    )

    raw_payload = models.JSONField(default=dict, blank=True)
    provider_timestamp = models.DateTimeField(null=True, blank=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["account", "phone_number", "-created_at"]),
            models.Index(fields=["content_type", "object_id"]),  # recommended for GFK queries [web:582]
            models.Index(fields=["account", "direction", "-created_at"]),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["account", "wam_id"],
                condition=~Q(wam_id=""),
                name="uq_whatsapp_message_account_wam_id",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.direction} | {self.phone_number} | {self.status or '-'}"
