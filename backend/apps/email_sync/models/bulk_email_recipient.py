from django.conf import settings
from django.db import models

from apps.email_sync.choices import BulkEmailErrorCode, BulkEmailRecipientStatus, BulkEmailSkipReason
from core.models import BaseModel


class BulkEmailRecipient(BaseModel):
    batch = models.ForeignKey(
        "email_sync.BulkEmailBatch",
        on_delete=models.CASCADE,
        related_name="recipients",
        db_index=True,
    )
    candidate = models.ForeignKey(
        "candidates.Candidate",
        on_delete=models.CASCADE,
        related_name="bulk_email_recipients",
        db_index=True,
    )
    coordinator = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="bulk_email_coordinated_recipients",
        db_index=True,
    )
    resolved_to_email = models.CharField(max_length=254, blank=True, default="")
    resolved_from_mailbox = models.CharField(max_length=255, blank=True, default="")
    status = models.CharField(
        max_length=16,
        choices=BulkEmailRecipientStatus.choices,
        default=BulkEmailRecipientStatus.QUEUED,
        db_index=True,
    )
    skip_reason = models.CharField(
        max_length=32,
        choices=BulkEmailSkipReason.choices,
        blank=True,
        default="",
    )
    error_code = models.CharField(
        max_length=32,
        choices=BulkEmailErrorCode.choices,
        blank=True,
        default="",
    )
    error_message = models.TextField(blank=True, default="")
    attempts = models.PositiveSmallIntegerField(default=0)
    sent_at = models.DateTimeField(null=True, blank=True)
    email_log = models.ForeignKey(
        "email_sync.EmailLog",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="bulk_email_recipients",
    )

    class Meta:
        db_table = "bulk_email_recipients"
        indexes = [
            models.Index(fields=["batch", "status"], name="bulk_email_recip_batch_st_idx"),
            models.Index(fields=["status", "updated_at"], name="bulk_email_recip_st_upd_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["batch", "candidate"],
                name="bulk_email_recipients_batch_candidate_uniq",
            ),
        ]

    def __str__(self) -> str:
        return f"BulkEmailRecipient #{self.pk} candidate={self.candidate_id} ({self.status})"
