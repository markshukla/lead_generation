"""Gmail-specific channel orchestrator."""

from apps.email_sync.channels.base_channel import BaseEmailChannel
from apps.email_sync.services.gmail_service import GmailService


class GmailChannel(BaseEmailChannel):
    service_class = GmailService
