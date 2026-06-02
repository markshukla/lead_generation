"""Outlook-specific channel orchestrator."""

import logging

from apps.email_sync.channels.base_channel import BaseEmailChannel
from apps.email_sync.services.outlook_service import OutlookService
from apps.email_sync.services.sync_result import SyncResult
from apps.email_sync.utils.email_identity import get_outlook_inbox_folder

logger = logging.getLogger(__name__)


class OutlookChannel(BaseEmailChannel):
    service_class = OutlookService

    def run_sync(self, **kwargs):
        """
        Run Graph delta sync. Accepts ``mode``, ``folder``, ``max_pages``.

        Returns SyncResult (structured counts).
        """
        folder = kwargs.pop("folder", None) or get_outlook_inbox_folder()
        mode = kwargs.pop("mode", "incremental")
        max_pages = kwargs.pop("max_pages", None)

        logger.info("Starting %s delta sync (mode=%s, folder=%s)...", self.provider_name, mode, folder)
        try:
            return self.service.run_delta_sync(
                folder=folder,
                mode=mode,
                max_pages=max_pages,
            )
        except ValueError:
            raise
        except Exception as exc:
            logger.exception("%s sync failed: %s", self.provider_name, exc)
            raise
