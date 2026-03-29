"""
Gmail Email Channel
===================
Orchestrates retrieving emails specifically via GmailService.
"""

from apps.email_sync.channels.base_channel import BaseEmailChannel
from apps.email_sync.services.gmail_service import GmailService
from core.enums import DirectionChoice

class GmailChannel(BaseEmailChannel):
    """
    Gmail-specific channel orchestrator.
    """
    
    def __init__(self, user, direction=DirectionChoice.INBOUND):
        # Instantiate the specific service with required auth context
        self.service = GmailService(user=user, direction=direction)
        self.provider_name = self.service.provider_name

    # Inherits run_sync from BaseEmailChannel