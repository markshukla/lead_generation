"""
Email Sync Selectors
====================
Read/query helpers for email sync models.
"""

from apps.email_sync.models import EmailLog, LinkedInRawData, TeamsChannelConfig


def get_email_log_queryset(*, user):
    """Return email logs visible to the user."""
    return EmailLog.objects.filter(user=user).order_by("-sent_at")


def get_email_log_by_message_id(*, message_id: str) -> EmailLog | None:
    """Return an email log by message id."""
    return EmailLog.objects.filter(message_id=message_id).first()


def get_linkedin_raw_data_queryset(*, user):
    """Return LinkedIn raw data rows sourced from the user's email logs."""
    return (
        LinkedInRawData.objects.filter(source_email_log__user=user)
        .select_related("source_email_log")
        .order_by("-created_at")
    )


def get_active_teams_channels():
    """Return active Teams channel configs."""
    return TeamsChannelConfig.objects.filter(is_active=True)
