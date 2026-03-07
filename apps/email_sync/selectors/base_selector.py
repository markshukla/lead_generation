"""
Base Email Selector
===================
Defines the interface and common DB queries for retrieving EmailLogs.
"""

from apps.email_sync.models import EmailLog
from core.enums import EmailStatusChoice

class BaseEmailSelector:
    """Base selector for querying email logs."""

    @staticmethod
    def get_email_logs(provider=None, status=None, limit=50):
        queryset = EmailLog.objects.all().order_by('-sent_at')
        if provider:
            queryset = queryset.filter(provider=provider)
        if status:
            queryset = queryset.filter(email_status=status)
        return queryset[:limit]

    @staticmethod
    def get_unreviewed_logs(provider=None):
        queryset = EmailLog.objects.filter(
            email_status__in=[EmailStatusChoice.UNREVIEWED, EmailStatusChoice.NOT_ACTIONED]
        )
        if provider:
            queryset = queryset.filter(provider=provider)
        return queryset

    @staticmethod
    def get_log_by_message_id(message_id: str):
        return EmailLog.objects.filter(message_id=message_id).first()

    @staticmethod
    def get_active_email_logs():
        """Base query: filter out soft-deleted items if applicable."""
        # Assuming BaseModel has is_active, otherwise just all()
        return EmailLog.objects.filter(is_active=True)

    @classmethod
    def get_actionable_emails(cls):
        """Stage 2: NOT_ACTIONED emails"""
        return cls.get_active_email_logs().filter(
            email_status=EmailStatusChoice.NOT_ACTIONED
        ).select_related('lead', 'user')

    @classmethod
    def get_emails_for_lead(cls, lead_id):
        return cls.get_active_email_logs().filter(lead_id=lead_id)

    @classmethod
    def get_emails_for_user(cls, user_id):
        return cls.get_active_email_logs().filter(user_id=user_id)
