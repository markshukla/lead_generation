"""
Base Email Service
==================
Defines the core business logic interface for email synchronization.
"""

import logging
from typing import Any, Dict, List, Optional, Tuple

from django.db import transaction

from apps.email_sync import selectors as email_selectors
from apps.email_sync.models import EmailLog

logger = logging.getLogger(__name__)

class BaseEmailService:
    """Abstract base service for parsing, sending, and processing emails."""
    
    provider_name = "generic"

    def fetch_emails(self, **kwargs) -> List[Dict[str, Any]]:
        """Fetch emails from the provider. Must be implemented by subclasses."""
        raise NotImplementedError("Subclasses must implement fetch_emails.")

    def send_email(self, recipient: str, subject: str, body: str, **kwargs) -> bool:
        """Send an email via the provider. Must be implemented by subclasses."""
        raise NotImplementedError("Subclasses must implement send_email.")

    def parse_payload(self, raw_payload: Any) -> Dict[str, Any]:
        """Normalize the provider's raw payload into a standard dict."""
        raise NotImplementedError("Subclasses must implement parse_payload.")

    @transaction.atomic
    def process_email(self, parsed_data: Dict[str, Any]) -> Tuple[Optional[EmailLog], bool]:
        """
        Processes normalized email data and saves it to the database as an EmailLog.

        Returns ``(email_log, created)`` where ``created`` is True only for newly inserted rows.
        """
        message_id = parsed_data.get('message_id')
        if not message_id:
            logger.warning(f"[{self.provider_name}] Cannot process email missing message_id.")
            return None, False

        existing_log = email_selectors.get_email_log_by_message_id(message_id=message_id)
        if existing_log:
            logger.info(f"[{self.provider_name}] EmailLog {message_id} already exists.")
            return existing_log, False

        email_log, created = EmailLog.objects.get_or_create(
            message_id=message_id,
            defaults={
                "provider": self.provider_name,
                **parsed_data,
            },
        )
        if not created:
            logger.info(f"[{self.provider_name}] EmailLog {message_id} already exists.")
            return email_log, False
        logger.info(f"[{self.provider_name}] Created new EmailLog: {email_log.id}")
        return email_log, True
