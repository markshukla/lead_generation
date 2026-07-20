import os
import uuid

from django.conf import settings
from django.db import models

from core.models import BaseModel


def bulk_email_custom_upload_path(instance, filename: str) -> str:
    basename = os.path.basename((filename or "attachment").replace("\\", "/"))
    return f"bulk_email/uploads/{uuid.uuid4().hex}_{basename}"


class BulkEmailCustomAttachment(BaseModel):
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="bulk_email_custom_attachments",
        db_index=True,
    )
    batch = models.ForeignKey(
        "email_sync.BulkEmailBatch",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="custom_attachments",
    )
    file = models.FileField(upload_to=bulk_email_custom_upload_path)
    original_filename = models.CharField(max_length=255)
    content_type = models.CharField(max_length=128, blank=True, default="")
    size_bytes = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "bulk_email_custom_attachments"
        indexes = [
            models.Index(fields=["uploaded_by", "-created_at"], name="bulk_email_custom_uploader_idx"),
            models.Index(fields=["batch", "-created_at"], name="bulk_email_custom_batch_idx"),
        ]

    def __str__(self) -> str:
        return self.original_filename or f"CustomAttachment #{self.pk}"
