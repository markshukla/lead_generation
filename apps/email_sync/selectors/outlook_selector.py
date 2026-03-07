"""
Outlook Email Selector
======================
Outlook-specific DB queries for EmailLog.
"""

from apps.email_sync.selectors.base_selector import BaseEmailSelector
from core.enums import EmailProviderChoice

class OutlookSelector(BaseEmailSelector):
    @staticmethod
    def get_outlook_logs(status=None, limit=50):
        return BaseEmailSelector.get_email_logs(
            provider=EmailProviderChoice.OUTLOOK, 
            status=status, 
            limit=limit
        )
