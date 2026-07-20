"""
Outlook Graph email configuration — settings-driven validation only.
"""

from __future__ import annotations

from django.conf import settings

from apps.email_sync.config.constants import OUTLOOK_GRAPH_REQUIRED_SETTINGS


class OutlookGraphEmailConfig:
    """Reads Outlook Graph credentials from Django settings."""

    @classmethod
    def missing_settings(cls) -> list[str]:
        missing: list[str] = []
        for key in OUTLOOK_GRAPH_REQUIRED_SETTINGS:
            value = getattr(settings, key, None)
            if not value or not str(value).strip():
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
