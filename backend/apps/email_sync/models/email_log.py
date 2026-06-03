"""
Email Log Model
===============
Stores inbound and outbound email interactions linked to Leads.

LinkedIn Raw Data Model
=======================
CSV/Excel rows parsed from email attachments.

Teams Channel Config
====================
Microsoft Teams notification channel configuration.
"""

from django.db import models

from apps.authentication.models import User
from apps.leads.models import Lead
from core.models import BaseModel
from core.enums import DirectionChoice, EmailStatusChoice, EmailProviderChoice
from apps.email_sync.utils import extract_recipients, has_attachments


class EmailLog(BaseModel):
    """
    Represents a single email (inbound or outbound) linked to a Lead.
    """

    lead = models.ForeignKey(
        Lead,
        on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name="email_logs",
        help_text="Auto-created Lead if relevant.",
    )
    user = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True, blank=True,
        related_name="managed_emails",
        help_text="Recruiter who acted on this email.",
    )
    candidate = models.ForeignKey(
        "candidates.Candidate",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="email_logs",
        help_text="Matched candidate from participant emails at sync time.",
    )
    mailbox = models.CharField(
        max_length=255,
        blank=True,
        default="",
        db_index=True,
        help_text="Source mailbox UPN (OUTLOOK_MAILBOX today; multi-mailbox later).",
    )
    thread = models.ForeignKey(
        "email_sync.ConversationThread",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="messages",
        help_text="Conversation thread this message belongs to.",
    )

    message_id = models.CharField(
        max_length=255,
        unique=True,
        help_text="Provider message id (Microsoft Graph id for Outlook).",
    )
    internet_message_id = models.CharField(
        max_length=512,
        blank=True,
        default="",
        db_index=True,
        help_text="RFC Message-ID header value (reply threading anchor).",
    )
    in_reply_to = models.CharField(max_length=512, blank=True, default="")
    references = models.TextField(blank=True, default="")
    conversation_id = models.CharField(
        max_length=255,
        blank=True,
        default="",
        db_index=True,
        help_text="Provider conversation id hint (Outlook); not sole grouper.",
    )
    is_read = models.BooleanField(default=False)
    sync_version = models.PositiveIntegerField(default=0)
    metadata = models.JSONField(default=dict, blank=True)
    direction  = models.CharField(
        max_length=10,
        choices=DirectionChoice.choices,
        default=DirectionChoice.INBOUND,
        help_text="Whether this email was Sent or Received.",
    )
    
    provider = models.CharField(
        max_length=50,
        choices=EmailProviderChoice.choices,
        default=EmailProviderChoice.GENERIC,
        help_text="The email provider mechanism used to sync or send this email."
    )

    sender    = models.EmailField(help_text="Email address of the sender.")
    recipient = models.TextField(help_text="Comma-separated TO recipients.")
    cc        = models.TextField(blank=True, null=True, help_text="Comma-separated CC.")
    bcc       = models.TextField(blank=True, null=True, help_text="Comma-separated BCC.")

    subject   = models.CharField(max_length=255, help_text="Subject line of the email.")
    body_text = models.TextField(blank=True, null=True, help_text="Plain text body of the email.")
    body_html = models.TextField(blank=True, null=True, help_text="HTML formatted body of the email.")
    attachments = models.JSONField(default=list, blank=True, help_text="Metadata for files attached to this email.")

    email_status = models.CharField(
        max_length=15,
        choices=EmailStatusChoice.choices,
        default=EmailStatusChoice.UNREVIEWED,
        db_index=True,
    )
    remark = models.TextField(blank=True, null=True, help_text="Recruiter notes.")

    sent_at    = models.DateTimeField()
    ip_address = models.GenericIPAddressField(blank=True, null=True)

    # GeoLite2-derived
    ip_country     = models.CharField(max_length=100, blank=True, null=True)
    ip_region      = models.CharField(max_length=100, blank=True, null=True)
    ip_city        = models.CharField(max_length=100, blank=True, null=True)
    ip_postal_code = models.CharField(max_length=20, blank=True, null=True)
    ip_latitude    = models.FloatField(blank=True, null=True)
    ip_longitude   = models.FloatField(blank=True, null=True)
    ip_timezone    = models.CharField(max_length=50, blank=True, null=True)
    location       = models.CharField(max_length=255, blank=True, null=True)

    class Meta:
        db_table = "email_logs"
        indexes  = [
            models.Index(fields=["user", "-sent_at"], name="email_logs_user_sent_idx"),
            models.Index(fields=["lead", "sent_at"]),
            models.Index(fields=["candidate", "-sent_at"], name="email_logs_candidate_sent_idx"),
            models.Index(fields=["mailbox", "sent_at"], name="email_logs_mailbox_sent_idx"),
            models.Index(fields=["thread", "sent_at"], name="email_logs_thread_sent_idx"),
            models.Index(fields=["email_status"]),
            models.Index(fields=["message_id"]),
            models.Index(fields=["sender", "sent_at"]),
            models.Index(fields=["direction", "sent_at"]),
        ]

    # ── helpers ──────────────────────────────────────────────────────────────
    def get_recipients_list(self):
        return extract_recipients(self.recipient)

    def has_attachments(self):
        return has_attachments(self.attachments)

    @property
    def is_unreviewed(self):
        return self.email_status in (None, EmailStatusChoice.UNREVIEWED)

    @property
    def needs_action(self):
        return self.email_status == EmailStatusChoice.NOT_ACTIONED

    @property
    def is_completed(self):
        return self.email_status == EmailStatusChoice.ACTIONED

    def __str__(self) -> str:
        return f"{self.subject[:50]} | {self.sender}"

