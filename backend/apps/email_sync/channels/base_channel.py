"""
Base Email Channel
==================
Orchestrator class for handling sync jobs, cron jobs, or retries.
"""

import logging
from typing import Optional
from apps.email_sync.services.base_service import BaseEmailService

logger = logging.getLogger(__name__)

class BaseEmailChannel:
    """Orchestrates high-level workflows using the underlying service."""

    def __init__(self, service_class: type(BaseEmailService)):
        self.service = service_class()
        self.provider_name = self.service.provider_name

    def run_sync(self, **kwargs) -> int:
        """
        Executes a synchronization job, returning the number of new emails saved.
        """
        logger.info(f"Starting {self.provider_name} sync...")
        try:
            raw_emails = self.service.fetch_emails(**kwargs)
            saved_count = 0
            
            for raw_email in raw_emails:
                parsed_data = self.service.parse_payload(raw_email)
                if not parsed_data:
                    continue
                email_log, created = self.service.process_email(parsed_data)
                if created:
                    saved_count += 1
                        
            logger.info(f"{self.provider_name} sync completed. Saved {saved_count} new emails.")
            return saved_count
        except ValueError:
            raise
        except Exception as e:
            logger.error(f"{self.provider_name} sync failed: {e}")
            return 0
