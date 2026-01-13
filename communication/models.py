from django.db import models
from authentication.models import User
from leads.models import Lead
from core.models import BaseModel
from core.enums import DirectionChoice, EmailStatusChoice, CaseChoice
from communication.helpers import extract_recipients, process_attachments



class EmailLog(BaseModel):
    lead = models.ForeignKey(
        Lead, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="email_logs",
        help_text="Auto-created Lead if relevant"
    )
    user = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="managed_emails",
        help_text="Recruiter who acted on this email"
    )

    message_id = models.CharField(max_length=255, unique=True)
    direction = models.CharField(
        max_length=10,
        choices=DirectionChoice.choices,
        default=DirectionChoice.INBOUND
    )

    sender = models.EmailField()
    recipient = models.TextField(help_text="Comma-separated TO recipients")
    cc = models.TextField(blank=True, null=True, help_text="Comma-separated CC")
    bcc = models.TextField(blank=True, null=True, help_text="Comma-separated BCC")

    subject = models.CharField(max_length=255)
    body_text = models.TextField(blank=True, null=True)
    body_html = models.TextField(blank=True, null=True)
    attachments = models.JSONField(default=list, blank=True)

    email_status = models.CharField(
        max_length=15,
        choices=EmailStatusChoice.choices,
        default=None, null=True, blank=True,
        help_text="NULL → NOT_ACTIONED → ACTIONED"
    )
    
    case_status = models.CharField(
        max_length=20, choices=CaseChoice.choices, default=None, null=True, blank=True,
        help_text="case_open=Create Lead, IRRELEVANT=Ignore"
    )
    
    remark = models.TextField(blank=True, null=True, help_text="Recruiter notes")

    sent_at = models.DateTimeField()
    ip_address = models.GenericIPAddressField(blank=True, null=True)
    
    # Optional: GeoLite2-derived fields (best-effort)
    ip_country = models.CharField(max_length=100, blank=True, null=True)
    ip_region = models.CharField(max_length=100, blank=True, null=True)
    ip_city = models.CharField(max_length=100, blank=True, null=True)
    ip_postal_code = models.CharField(max_length=20, blank=True, null=True)
    ip_latitude = models.FloatField(blank=True, null=True)
    ip_longitude = models.FloatField(blank=True, null=True)
    ip_timezone = models.CharField(max_length=50, blank=True, null=True)
    location = models.CharField(max_length=255, blank=True, null=True)

    class Meta:
        db_table = "email_logs"
        indexes = [
            models.Index(fields=['lead', 'sent_at']),
            models.Index(fields=['email_status']),
            models.Index(fields=['case_status']),
            models.Index(fields=['message_id']),
            models.Index(fields=['sender', 'sent_at']),
            models.Index(fields=['direction', 'sent_at']),
        ]

    
    def get_recipients_list(self):
        """Return parsed TO recipients as list"""
        return extract_recipients(self.recipient)

    def has_attachments(self):
        """Return True if email has attachments"""
        return process_attachments(self.attachments)
    @property
    def is_unreviewed(self):
        return self.email_status is None or self.email_status == EmailStatusChoice.UNREVIEWED

    @property
    def needs_action(self):
        return self.email_status == EmailStatusChoice.NOT_ACTIONED

    @property
    def is_completed(self):
        return self.email_status == EmailStatusChoice.ACTIONED

    def __str__(self):
        return f"{self.subject[:50]} | {self.sender}"