"""
Email Sync State
================
Persists Microsoft Graph delta tokens and pagination cursors per mailbox/folder.
"""

from django.db import models

from apps.authentication.models import User
from core.models import BaseModel
from core.enums import EmailProviderChoice


class EmailSyncState(BaseModel):
    """
    Tracks incremental sync cursor for a provider mailbox + folder.

    - ``delta_link``: Graph ``@odata.deltaLink`` after a completed delta round.
    - ``next_link``: In-progress ``@odata.nextLink`` when a sync request stops early (page cap).
    """

    provider = models.CharField(
        max_length=50,
        choices=EmailProviderChoice.choices,
        default=EmailProviderChoice.OUTLOOK,
        db_index=True,
    )
    mailbox = models.CharField(max_length=255, db_index=True, help_text="Shared mailbox UPN or object ID.")
    folder = models.CharField(max_length=100, db_index=True, help_text="Mail folder, e.g. Inbox or SentItems.")
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="email_sync_states",
        help_text="Recruiter who triggered sync; scopes state per user when set.",
    )

    delta_link = models.TextField(blank=True, null=True)
    next_link = models.TextField(blank=True, null=True)

    last_synced_at = models.DateTimeField(blank=True, null=True)
    last_message_received_at = models.DateTimeField(blank=True, null=True)
    last_sync_status = models.CharField(max_length=32, blank=True, default="")
    last_error = models.TextField(blank=True, null=True)

    class Meta:
        db_table = "email_sync_states"
        constraints = [
            models.UniqueConstraint(
                fields=["provider", "mailbox", "folder", "user"],
                name="uniq_email_sync_state_mailbox_folder_user",
            ),
        ]
        indexes = [
            models.Index(fields=["provider", "mailbox", "folder"], name="email_sync__provider_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.provider}:{self.mailbox}/{self.folder}"
