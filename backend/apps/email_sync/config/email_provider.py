"""
Email provider registry and factory — extensible, settings-driven selection.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from rest_framework.response import Response

from apps.authentication.models import User
from apps.email_sync.config.constants import (
    EMAIL_ERROR_CODE_NOT_CONFIGURED,
    EMAIL_NOT_CONFIGURED_HTTP_STATUS,
    EMAIL_NOT_CONFIGURED_MESSAGE,
)
from apps.email_sync.config.outlook_graph_config import OutlookGraphEmailConfig
from apps.email_sync.services.email_sender import EmailSender


logger = logging.getLogger(__name__)


class EmailConfigurationError(Exception):
    """Raised when no email provider is configured for outbound/send actions."""

    def __init__(
        self,
        *,
        missing_settings: list[str] | None = None,
        code: str = EMAIL_ERROR_CODE_NOT_CONFIGURED,
        message: str = EMAIL_NOT_CONFIGURED_MESSAGE,
    ) -> None:
        self.missing_settings = list(missing_settings or [])
        self.code = code
        self.message = message
        super().__init__(message)


@dataclass(frozen=True)
class EmailProviderDescriptor:
    provider_id: str
    config_class: type
    sender_factory: Callable[..., EmailSender]
    priority: int = 0


def _build_shared_mailbox_sender(*, user: User | None = None, **_kwargs: Any) -> EmailSender:
    from apps.email_sync.services.shared_mailbox_sender import SharedMailboxSender

    return SharedMailboxSender(user=user)


EMAIL_PROVIDER_REGISTRY: tuple[EmailProviderDescriptor, ...] = (
    EmailProviderDescriptor(
        provider_id="outlook_graph",
        config_class=OutlookGraphEmailConfig,
        sender_factory=_build_shared_mailbox_sender,
        priority=0,
    ),
)


class EmailProviderFactory:
    @staticmethod
    def is_available() -> bool:
        return any(
            descriptor.config_class.is_configured() for descriptor in EMAIL_PROVIDER_REGISTRY
        )

    @staticmethod
    def get_sender(*, user: User | None = None) -> EmailSender:
        for descriptor in sorted(EMAIL_PROVIDER_REGISTRY, key=lambda entry: entry.priority):
            if descriptor.config_class.is_configured():
                return descriptor.sender_factory(user=user)
        missing = OutlookGraphEmailConfig.missing_settings()
        raise EmailConfigurationError(missing_settings=missing)

    @staticmethod
    def missing_settings() -> list[str]:
        """Missing settings for the highest-priority provider (V1: Outlook Graph)."""
        if not EMAIL_PROVIDER_REGISTRY:
            return []
        primary = min(EMAIL_PROVIDER_REGISTRY, key=lambda entry: entry.priority)
        return primary.config_class.missing_settings()


def email_not_configured_response(*, missing_settings: list[str] | None = None) -> Response:
    if missing_settings:
        logger.warning(
            "Email action blocked; missing settings: %s",
            ", ".join(missing_settings),
        )
    return Response(
        {
            "success": False,
            "error": {
                "code": EMAIL_ERROR_CODE_NOT_CONFIGURED,
                "message": EMAIL_NOT_CONFIGURED_MESSAGE,
            },
        },
        status=EMAIL_NOT_CONFIGURED_HTTP_STATUS,
    )
