"""
Microsoft Graph client-credentials authentication.

Backend-only flow for a single shared business mailbox.
Tokens are acquired at runtime and cached in process memory only.
"""

from __future__ import annotations

import logging
import threading
import time

import msal
from django.conf import settings

from apps.email_sync.constants import OUTLOOK_APP_SCOPE, OUTLOOK_AUTH_CONFIG_MESSAGE

logger = logging.getLogger(__name__)

# Refresh slightly before expiry to avoid edge-case 401s during long syncs.
_TOKEN_SKEW_SECONDS = 60


class OutlookAuthenticationError(ValueError):
    """Raised when client-credentials auth cannot obtain a Graph access token."""


class OutlookClientCredentialsAuth:
    """
    MSAL ConfidentialClientApplication wrapper.

    Uses application permissions (.default scope). No refresh tokens, files,
    or user interaction — suitable for cron/Celery and manual sync endpoints.
    """

    _lock = threading.Lock()
    _cached_token: str | None = None
    _expires_at: float = 0.0

    def __init__(
        self,
        client_id: str | None = None,
        client_secret: str | None = None,
        authority: str | None = None,
        scope: list[str] | None = None,
    ):
        self.client_id = client_id or getattr(settings, "AZURE_CLIENT_ID", None)
        self.client_secret = client_secret or getattr(settings, "AZURE_CLIENT_SECRET", None)
        self.authority = authority or getattr(settings, "AZURE_AUTHORITY", None)
        self.scope = scope or OUTLOOK_APP_SCOPE

    def _validate_config(self) -> None:
        missing = []
        if not self.client_id:
            missing.append("AZURE_CLIENT_ID")
        if not self.client_secret:
            missing.append("AZURE_CLIENT_SECRET")
        if not self.authority:
            missing.append("AZURE_TENANT_ID")
        if not getattr(settings, "OUTLOOK_MAILBOX", None):
            missing.append("OUTLOOK_MAILBOX")
        if missing:
            raise OutlookAuthenticationError(
                f"{OUTLOOK_AUTH_CONFIG_MESSAGE} Missing: {', '.join(missing)}."
            )

    def _build_app(self) -> msal.ConfidentialClientApplication:
        return msal.ConfidentialClientApplication(
            self.client_id,
            authority=self.authority,
            client_credential=self.client_secret,
        )

    def _token_valid(self) -> bool:
        return bool(self._cached_token) and time.time() < (self._expires_at - _TOKEN_SKEW_SECONDS)

    def invalidate(self) -> None:
        """Force the next call to acquire a fresh token."""
        with self._lock:
            self.__class__._cached_token = None
            self.__class__._expires_at = 0.0

    def get_access_token(self) -> str:
        if self._token_valid():
            return self._cached_token  # type: ignore[return-value]

        with self._lock:
            if self._token_valid():
                return self._cached_token  # type: ignore[return-value]

            self._validate_config()
            app = self._build_app()
            result = app.acquire_token_for_client(scopes=self.scope)

            if not result or "access_token" not in result:
                error_detail = ""
                if isinstance(result, dict):
                    error_detail = result.get("error_description") or result.get("error") or ""
                message = OUTLOOK_AUTH_CONFIG_MESSAGE
                if error_detail:
                    message = f"{message} ({error_detail})"
                raise OutlookAuthenticationError(message)

            expires_in = int(result.get("expires_in", 3600))
            self.__class__._cached_token = result["access_token"]
            self.__class__._expires_at = time.time() + expires_in
            logger.debug("Acquired new Graph client-credentials token (expires_in=%ss).", expires_in)
            return self._cached_token  # type: ignore[return-value]
