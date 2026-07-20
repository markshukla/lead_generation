from django.conf import settings
from django.db import models

from apps.email_sync.choices import BulkEmailBatchStatus, BulkEmailMergeMode
from core.models import BaseModel


class BulkEmailBatch(BaseModel):
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="bulk_email_batches",
        db_index=True,
    )
    job = models.ForeignKey(
        "jobs.JobDescription",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="bulk_email_batches",
    )
    subject_template = models.TextField()
    body_html_template = models.TextField()
    merge_mode = models.CharField(
        max_length=32,
        choices=BulkEmailMergeMode.choices,
        default=BulkEmailMergeMode.PER_CANDIDATE,
    )
    merge_coordinator = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="bulk_email_merge_batches",
    )
    attachment_types = models.JSONField(default=list, blank=True)
    cc_addresses = models.JSONField(default=list, blank=True)
    bcc_addresses = models.JSONField(default=list, blank=True)
    status = models.CharField(
        max_length=16,
        choices=BulkEmailBatchStatus.choices,
        default=BulkEmailBatchStatus.QUEUED,
        db_index=True,
    )
    request_key = models.CharField(max_length=64, db_index=True)
    total_count = models.PositiveIntegerField(default=0)
    sent_count = models.PositiveIntegerField(default=0)
    failed_count = models.PositiveIntegerField(default=0)
    skipped_count = models.PositiveIntegerField(default=0)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "bulk_email_batches"
        indexes = [
            models.Index(fields=["created_by", "-created_at"], name="bulk_email_batches_user_idx"),
            models.Index(fields=["status", "-created_at"], name="bulk_email_batches_status_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["created_by", "request_key"],
                name="bulk_email_batches_user_request_key_uniq",
            ),
        ]

    def __str__(self) -> str:
        return f"BulkEmailBatch #{self.pk} ({self.status})"
