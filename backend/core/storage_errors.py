"""
Lightweight detection of S3 / file-storage configuration failures.
"""

from __future__ import annotations

STORAGE_CONFIGURATION_DEFAULT_MESSAGE = (
    "Resume upload failed because file storage is unavailable. "
    "Check your S3 configuration or disable S3 for local development."
)

# AWS ClientError codes that indicate misconfiguration or bad credentials.
_CLIENT_ERROR_CONFIGURATION_CODES = frozenset({
    "InvalidAccessKeyId",
    "SignatureDoesNotMatch",
    "AccessDenied",
    "InvalidToken",
    "ExpiredToken",
    "AuthorizationHeaderMalformed",
    "PermanentRedirect",
    "PermanentRedirectControl",
    "InvalidEndpoint",
    "InvalidBucketName",
    "NoSuchBucket",
    "IllegalLocationConstraintException",
})

# Transient network errors are not configuration failures — excluded on purpose.


class StorageConfigurationError(Exception):
    """Raised when file storage is misconfigured or credentials are invalid."""

    def __init__(self, message: str | None = None) -> None:
        super().__init__(message or STORAGE_CONFIGURATION_DEFAULT_MESSAGE)


def _client_error_code(exc: BaseException) -> str | None:
    try:
        from botocore.exceptions import ClientError
    except ImportError:
        return None
    if isinstance(exc, ClientError):
        return str(exc.response.get("Error", {}).get("Code", "") or "")
    return None


def _matches_storage_configuration(exc: BaseException) -> bool:
    code = _client_error_code(exc)
    if code and code in _CLIENT_ERROR_CONFIGURATION_CODES:
        return True

    try:
        from botocore.exceptions import (
            BotoCoreError,
            ClientError,
            ConnectionClosedError,
            ConnectTimeoutError,
            EndpointConnectionError,
            NoCredentialsError,
            PartialCredentialsError,
            ReadTimeoutError,
        )
    except ImportError:
        BotoCoreError = ClientError = ConnectionClosedError = ConnectTimeoutError = ()  # type: ignore[misc, assignment]
        EndpointConnectionError = NoCredentialsError = PartialCredentialsError = ReadTimeoutError = ()  # type: ignore[misc, assignment]

    if isinstance(exc, (NoCredentialsError, PartialCredentialsError, EndpointConnectionError)):
        return True

    if isinstance(exc, (ConnectTimeoutError, ReadTimeoutError)):
        return False

    if isinstance(exc, ClientError):
        return code in _CLIENT_ERROR_CONFIGURATION_CODES if code else False

    # django-storages / boto3 may wrap errors in generic Exception with __cause__
    return False


def is_storage_configuration_error(exc: BaseException | None) -> bool:
    """Return True only for genuine storage/S3 configuration or credential failures."""
    seen: set[int] = set()
    current: BaseException | None = exc
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        if _matches_storage_configuration(current):
            return True
        current = current.__cause__ or current.__context__
    return False
