"""
Outlook Email Channel
=====================
Orchestrates retrieving emails specifically via OutlookService.
"""

from apps.email_sync.channels.base_channel import BaseEmailChannel
from apps.email_sync.services.outlook_service import OutlookService
from core.enums import DirectionChoice

class OutlookChannel(BaseEmailChannel):
    """
    Outlook-specific channel orchestrator.
    """
    
    def __init__(self, user, direction=DirectionChoice.INBOUND):
        self.service = OutlookService(user=user, direction=direction)
        self.provider_name = self.service.provider_name

    # Inherits run_sync from BaseEmailChannel
