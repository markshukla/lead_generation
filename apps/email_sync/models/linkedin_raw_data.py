from django.db import models
from core.models import BaseModel
from apps.email_sync.models.email_log import EmailLog

class LinkedInRawData(BaseModel):
    """Raw rows parsed from CSV/Excel attachments in emails."""

    source_email_log = models.ForeignKey(
        EmailLog,
        on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name="linkedin_data",
    )
    data         = models.JSONField(default=dict)
    is_processed = models.BooleanField(default=False)
    processed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "linkedin_raw_data"
        indexes  = [
            models.Index(fields=["source_email_log"]),
            models.Index(fields=["is_processed"]),
        ]

    def __str__(self) -> str:
        return f"Data from {self.source_email_log_id} ({self.created_at.date()})"
