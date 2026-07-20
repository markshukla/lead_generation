"""
User-facing bulk email error codes and safe exception classification.
"""

from __future__ import annotations

import re

from apps.email_sync.config.constants import EMAIL_NOT_CONFIGURED_MESSAGE
from apps.email_sync.config.email_provider import EmailConfigurationError
from apps.email_sync.choices import BulkEmailErrorCode, BulkEmailSkipReason
from apps.email_sync.providers.outlook_auth import OutlookAuthenticationError
from apps.email_sync.providers.outlook_client import OutlookGraphAPIError

USER_FRIENDLY_MESSAGES: dict[str, str] = {
    BulkEmailErrorCode.INVALID_EMAIL: "Candidate email address is invalid.",
    BulkEmailErrorCode.MISSING_EMAIL: "Candidate does not have an email address.",
    BulkEmailErrorCode.MISSING_RESUME: "Resume file is not available for this candidate.",
    BulkEmailErrorCode.JD_NOT_FOUND: "Job description file is not available.",
    BulkEmailErrorCode.ATTACHMENT_UNAVAILABLE: "One or more attachments could not be loaded.",
    BulkEmailErrorCode.GRAPH_AUTH_FAILED: "Unable to authenticate with Microsoft Graph.",
    BulkEmailErrorCode.GRAPH_API_ERROR: "Microsoft Outlook service is temporarily unavailable.",
    BulkEmailErrorCode.GRAPH_TIMEOUT: "Microsoft Graph request timed out. Please try again.",
    BulkEmailErrorCode.RATE_LIMITED: "Microsoft Graph rate limit reached. Please try again later.",
    BulkEmailErrorCode.ATTACHMENT_TOO_LARGE: "Email attachment exceeds the maximum allowed size.",
    BulkEmailErrorCode.MERGE_ERROR: "Unable to prepare email content for this candidate.",
    BulkEmailErrorCode.UNKNOWN_ERROR: "An unexpected error occurred while sending this email.",
    BulkEmailErrorCode.EMAIL_NOT_CONFIGURED: EMAIL_NOT_CONFIGURED_MESSAGE,
}

_SKIP_REASON_TO_ERROR_CODE: dict[str, str] = {
    BulkEmailSkipReason.MISSING_EMAIL: BulkEmailErrorCode.MISSING_EMAIL,
    BulkEmailSkipReason.INVALID_EMAIL: BulkEmailErrorCode.INVALID_EMAIL,
    BulkEmailSkipReason.MISSING_RESUME: BulkEmailErrorCode.MISSING_RESUME,
    BulkEmailSkipReason.MISSING_JD: BulkEmailErrorCode.JD_NOT_FOUND,
    BulkEmailSkipReason.DUPLICATE_IN_BATCH: BulkEmailErrorCode.INVALID_EMAIL,
}

_ATTACHMENT_SKIP_TO_ERROR_CODE: dict[str, str] = {
    "MISSING_RESUME": BulkEmailErrorCode.MISSING_RESUME,
    "MISSING_JD": BulkEmailErrorCode.JD_NOT_FOUND,
    "ATTACHMENT_UNAVAILABLE": BulkEmailErrorCode.ATTACHMENT_UNAVAILABLE,
    "ATTACHMENT_TOO_LARGE": BulkEmailErrorCode.ATTACHMENT_TOO_LARGE,
}

_GRAPH_STATUS_PATTERN = re.compile(r"Microsoft Graph API error (\d+)", re.IGNORECASE)


def user_message_for_code(error_code: str, *, fallback: str = "") -> str:
    if error_code:
        return USER_FRIENDLY_MESSAGES.get(error_code, fallback or USER_FRIENDLY_MESSAGES[BulkEmailErrorCode.UNKNOWN_ERROR])
    return fallback or USER_FRIENDLY_MESSAGES[BulkEmailErrorCode.UNKNOWN_ERROR]


def error_code_for_skip_reason(skip_reason: str) -> str:
    return _SKIP_REASON_TO_ERROR_CODE.get(skip_reason, BulkEmailErrorCode.UNKNOWN_ERROR)


def error_code_for_attachment_skip(skip_reason: str) -> str:
    return _ATTACHMENT_SKIP_TO_ERROR_CODE.get(skip_reason, BulkEmailErrorCode.UNKNOWN_ERROR)


def user_message_for_skip_reason(skip_reason: str) -> str:
    code = error_code_for_skip_reason(skip_reason)
    if skip_reason == BulkEmailSkipReason.DUPLICATE_IN_BATCH:
        return "This email address appears more than once in the batch."
    return user_message_for_code(code)


def classify_exception(exc: BaseException) -> tuple[str, str]:
    """
    Map an internal exception to (error_code, user_message).
    Never returns raw traceback or internal details.
    """
    if isinstance(exc, EmailConfigurationError):
        return BulkEmailErrorCode.EMAIL_NOT_CONFIGURED, user_message_for_code(
            BulkEmailErrorCode.EMAIL_NOT_CONFIGURED
        )

    if isinstance(exc, OutlookAuthenticationError):
        return BulkEmailErrorCode.GRAPH_AUTH_FAILED, user_message_for_code(BulkEmailErrorCode.GRAPH_AUTH_FAILED)

    if isinstance(exc, OutlookGraphAPIError):
        return _classify_graph_api_error(str(exc))

    message = str(exc).lower()
    if isinstance(exc, (TimeoutError,)):
        return BulkEmailErrorCode.GRAPH_TIMEOUT, user_message_for_code(BulkEmailErrorCode.GRAPH_TIMEOUT)

    if "timed out" in message or "timeout" in message:
        return BulkEmailErrorCode.GRAPH_TIMEOUT, user_message_for_code(BulkEmailErrorCode.GRAPH_TIMEOUT)

    if "network error" in message:
        return BulkEmailErrorCode.GRAPH_TIMEOUT, user_message_for_code(BulkEmailErrorCode.GRAPH_TIMEOUT)

    if "attachment" in message and ("large" in message or "size" in message or "limit" in message):
        return BulkEmailErrorCode.ATTACHMENT_TOO_LARGE, user_message_for_code(BulkEmailErrorCode.ATTACHMENT_TOO_LARGE)
    if "attachment" in message and any(token in message for token in ("missing", "unavailable", "read", "storage")):
        return BulkEmailErrorCode.ATTACHMENT_UNAVAILABLE, user_message_for_code(BulkEmailErrorCode.ATTACHMENT_UNAVAILABLE)

    if isinstance(exc, (AttributeError, TypeError, ValueError)) and any(
        token in message for token in ("merge", "strip", "phonenumber", "template")
    ):
        return BulkEmailErrorCode.MERGE_ERROR, user_message_for_code(BulkEmailErrorCode.MERGE_ERROR)

    return BulkEmailErrorCode.UNKNOWN_ERROR, user_message_for_code(BulkEmailErrorCode.UNKNOWN_ERROR)


def _classify_graph_api_error(raw_message: str) -> tuple[str, str]:
    match = _GRAPH_STATUS_PATTERN.search(raw_message or "")
    status_code = int(match.group(1)) if match else None

    if status_code == 401:
        return BulkEmailErrorCode.GRAPH_AUTH_FAILED, user_message_for_code(BulkEmailErrorCode.GRAPH_AUTH_FAILED)
    if status_code == 429:
        return BulkEmailErrorCode.RATE_LIMITED, user_message_for_code(BulkEmailErrorCode.RATE_LIMITED)
    if status_code in {408, 503, 504}:
        return BulkEmailErrorCode.GRAPH_TIMEOUT, user_message_for_code(BulkEmailErrorCode.GRAPH_TIMEOUT)

    lowered = (raw_message or "").lower()
    if "network error" in lowered or "timed out" in lowered or "timeout" in lowered:
        return BulkEmailErrorCode.GRAPH_TIMEOUT, user_message_for_code(BulkEmailErrorCode.GRAPH_TIMEOUT)
    if "rate" in lowered and "limit" in lowered:
        return BulkEmailErrorCode.RATE_LIMITED, user_message_for_code(BulkEmailErrorCode.RATE_LIMITED)
    if "auth" in lowered or "unauthorized" in lowered or "token" in lowered:
        return BulkEmailErrorCode.GRAPH_AUTH_FAILED, user_message_for_code(BulkEmailErrorCode.GRAPH_AUTH_FAILED)
    if "attachment" in lowered and ("large" in lowered or "size" in lowered):
        return BulkEmailErrorCode.ATTACHMENT_TOO_LARGE, user_message_for_code(BulkEmailErrorCode.ATTACHMENT_TOO_LARGE)

    return BulkEmailErrorCode.GRAPH_API_ERROR, user_message_for_code(BulkEmailErrorCode.GRAPH_API_ERROR)
