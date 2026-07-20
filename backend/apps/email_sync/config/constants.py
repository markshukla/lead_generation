"""
Central constants for email provider configuration.

Single source for required settings, error codes, and user-facing messages.
"""

from __future__ import annotations

from rest_framework import status

OUTLOOK_GRAPH_REQUIRED_SETTINGS: tuple[str, ...] = (
    "AZURE_TENANT_ID",
    "AZURE_CLIENT_ID",
    "AZURE_CLIENT_SECRET",
    "OUTLOOK_MAILBOX",
)

# Django settings keys match .env variable names for Outlook Graph V1.
OUTLOOK_GRAPH_ENV_VAR_NAMES: tuple[str, ...] = OUTLOOK_GRAPH_REQUIRED_SETTINGS

EMAIL_ERROR_CODE_NOT_CONFIGURED = "EMAIL_NOT_CONFIGURED"
EMAIL_NOT_CONFIGURED_MESSAGE = "The service is temporarily unavailable."
EMAIL_NOT_CONFIGURED_HTTP_STATUS = status.HTTP_503_SERVICE_UNAVAILABLE


def build_outlook_auth_config_message() -> str:
    """Admin-facing message listing required settings (names only)."""
    names = ", ".join(OUTLOOK_GRAPH_REQUIRED_SETTINGS)
    return (
        "Outlook client-credentials auth is not configured. "
        f"Set {names} in .env. "
        "Ensure Graph application permissions are granted with admin consent."
    )
