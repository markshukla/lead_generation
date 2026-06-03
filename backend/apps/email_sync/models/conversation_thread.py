"""
Conversation thread summary for candidate-scoped email lists.
"""

from django.db import models

from core.models import BaseModel
from core.enums import DirectionChoice, EmailProviderChoice


class ConversationThread(BaseModel):
    """
    Materialized thread row for fast left-panel listing.
    Messages live on EmailLog with FK to this model.
    """

    candidate = models.ForeignKey(
        "candidates.Candidate",
        on_delete=models.CASCADE,
        related_name="email_threads",
    )
    provider = models.CharField(
        max_length=50,
        choices=EmailProviderChoice.choices,
        default=EmailProviderChoice.OUTLOOK,
    )
    mailbox = models.CharField(max_length=255, db_index=True, blank=True, default="")
    thread_key = models.CharField(max_length=64, db_index=True)

    subject = models.CharField(max_length=255, blank=True, default="")
    subject_normalized = models.CharField(max_length=255, blank=True, default="")
    last_message_at = models.DateTimeField(db_index=True)
    last_preview = models.TextField(blank=True, default="")
    last_direction = models.CharField(
        max_length=10,
        choices=DirectionChoice.choices,
        blank=True,
        default="",
    )

    unread_count = models.PositiveIntegerField(default=0)
    message_count = models.PositiveIntegerField(default=0)
    is_closed = models.BooleanField(default=False)
    metadata = models.JSONField(default=dict, blank=True)

    class Meta:
        db_table = "conversation_threads"
        constraints = [
            models.UniqueConstraint(
                fields=["candidate", "mailbox", "thread_key"],
                name="uniq_thread_per_candidate_mailbox",
            ),
        ]
        indexes = [
            models.Index(fields=["candidate", "-last_message_at"], name="conv_thread_cand_last_idx"),
            models.Index(
                fields=["candidate", "mailbox", "-last_message_at"],
                name="conv_thread_cand_mbox_last_idx",
            ),
            models.Index(fields=["mailbox", "-last_message_at"], name="conv_thread_mbox_last_idx"),
        ]

    def __str__(self) -> str:
        return f"Thread {self.thread_key[:8]}… | {self.subject[:40]}"
