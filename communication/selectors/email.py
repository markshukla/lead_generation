from communication.models import EmailLog
from core.enums import EmailStatusChoice

def get_active_email_logs():
    """Base query: filter out soft-deleted items."""
    return EmailLog.objects.filter(is_active=True)

def get_unreviewed_emails():
    """Stage 1: NULL/unreviewed emails"""
    return get_active_email_logs().filter(
        email_status__isnull=True
    ).select_related('lead', 'user')

def get_actionable_emails():
    """Stage 2: NOT_ACTIONED emails"""
    return get_active_email_logs().filter(
        email_status=EmailStatusChoice.NOT_ACTIONED
    ).select_related('lead', 'user')

def get_emails_for_lead(lead_id):
    return get_active_email_logs().filter(lead_id=lead_id)

def get_emails_for_user(user_id):
    return get_active_email_logs().filter(user_id=user_id)
