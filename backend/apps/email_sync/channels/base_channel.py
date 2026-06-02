"""
Base Email Channel
==================
Orchestrator class for handling sync jobs, cron jobs, or retries.
"""

import logging

from apps.email_sync.services.base_service import BaseEmailService
from core.enums import DirectionChoice

logger = logging.getLogger(__name__)


class BaseEmailChannel:
    """Orchestrates high-level workflows using the underlying service."""

    service_class: type[BaseEmailService] | None = None

    def __init__(self, user, direction=DirectionChoice.INBOUND):
        if self.service_class is None:
            raise NotImplementedError(f"{self.__class__.__name__} must set service_class")
        self.service = self.service_class(user=user, direction=direction)
        self.provider_name = self.service.provider_name

    def run_sync(self, **kwargs) -> int:
        """Executes a synchronization job, returning the number of new emails saved."""
        logger.info("Starting %s sync...", self.provider_name)
        try:
            raw_emails = self.service.fetch_emails(**kwargs)
            saved_count = 0

            for raw_email in raw_emails:
                parsed_data = self.service.parse_payload(raw_email)
                if not parsed_data:
                    continue
                _, created = self.service.process_email(parsed_data)
                if created:
                    saved_count += 1

            logger.info("%s sync completed. Saved %s new emails.", self.provider_name, saved_count)
            return saved_count
        except ValueError:
            raise
        except Exception as exc:
            logger.error("%s sync failed: %s", self.provider_name, exc)
            return 0
