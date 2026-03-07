"""
Gmail Email Selector
====================
Gmail-specific DB queries for EmailLog.
"""

from apps.email_sync.selectors.base_selector import BaseEmailSelector
from core.enums import EmailProviderChoice

class GmailSelector(BaseEmailSelector):
    @staticmethod
    def get_gmail_logs(status=None, limit=50):
        return BaseEmailSelector.get_email_logs(
            provider=EmailProviderChoice.GMAIL, 
            status=status, 
            limit=limit
        )

