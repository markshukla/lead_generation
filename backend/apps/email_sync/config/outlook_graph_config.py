"""
Outlook Graph email configuration — settings-driven validation only.
"""

from __future__ import annotations

from django.conf import settings

from apps.email_sync.config.constants import OUTLOOK_GRAPH_REQUIRED_SETTINGS
from apps.email_sync.config.outlook_graph_setting_validation import (
    is_azure_client_secret_id_not_value,
    is_outlook_graph_placeholder_value,
)


class OutlookGraphEmailConfig:
    """Reads Outlook Graph credentials from Django settings."""

    @classmethod
    def missing_settings(cls) -> list[str]:
        missing: list[str] = []
        for key in OUTLOOK_GRAPH_REQUIRED_SETTINGS:
            value = getattr(settings, key, None)
            if is_outlook_graph_placeholder_value(value):
                missing.append(key)
                continue
            if key == "AZURE_CLIENT_SECRET" and is_azure_client_secret_id_not_value(value):
                missing.append(key)
        return missing

    @classmethod
    def is_configured(cls) -> bool:
        return not cls.missing_settings()

    @classmethod
    def ensure_configured(cls) -> None:
        from apps.email_sync.config.email_provider import EmailConfigurationError

        missing = cls.missing_settings()
        if missing:
            raise EmailConfigurationError(missing_settings=missing)
