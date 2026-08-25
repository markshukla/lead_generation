"""
Lightweight detection of S3 / file-storage configuration failures.
"""

from __future__ import annotations

STORAGE_CONFIGURATION_DEFAULT_MESSAGE = (
    "File upload failed because file storage is unavailable. "
    "Check your storage configuration."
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
    "NotSignedUp",
    "BucketRegionError",
})

# Transient network errors are not configuration failures — excluded on purpose.


class StorageConfigurationError(Exception):
    """Raised when file storage is misconfigured or credentials are invalid."""

    def __init__(self, message: str | None = None) -> None:
        super().__init__(message or STORAGE_CONFIGURATION_DEFAULT_MESSAGE)


class StorageObjectNotFoundError(FileNotFoundError):
    """Raised when a requested storage object does not exist."""

    def __init__(self, storage_key: str, message: str | None = None) -> None:
        self.storage_key = storage_key
        super().__init__(message or f"Storage object not found: {storage_key}")


def _client_error_code(exc: BaseException) -> str | None:
    try:
        from botocore.exceptions import ClientError
    except ImportError:
        return None
    if isinstance(exc, ClientError):
        return str(exc.response.get("Error", {}).get("Code", "") or "")
    return None


def _supabase_status_code(exc: BaseException) -> int | None:
    for attr in ("status_code", "status", "code"):
        value = getattr(exc, attr, None)
        if isinstance(value, int):
            return value
        if isinstance(value, str) and value.isdigit():
            return int(value)
    return None


def _matches_storage_configuration(exc: BaseException) -> bool:
    if isinstance(exc, StorageConfigurationError):
        return True

    code = _client_error_code(exc)
    if code and code in _CLIENT_ERROR_CONFIGURATION_CODES:
        return True

    try:
        from botocore.exceptions import (
            ClientError,
            ConnectTimeoutError,
            EndpointConnectionError,
            NoCredentialsError,
            PartialCredentialsError,
            ReadTimeoutError,
        )
    except ImportError:
        return False

    if isinstance(exc, (NoCredentialsError, PartialCredentialsError, EndpointConnectionError)):
        return True

    if isinstance(exc, (ConnectTimeoutError, ReadTimeoutError)):
        return False

    if isinstance(exc, ClientError):
        return code in _CLIENT_ERROR_CONFIGURATION_CODES if code else False

    status_code = _supabase_status_code(exc)
    if status_code in {401, 403}:
        return True
    if status_code in {400, 404}:
        message = str(exc).lower()
        if "bucket" in message or "supabase" in message or "storage" in message:
            return True

    if isinstance(exc, ValueError):
        message = str(exc).lower()
        if "missing s3 configuration" in message or "missing supabase configuration" in message:
            return True

    message = str(exc).lower()
    if "invalid api key" in message or "invalid jwt" in message or "supabase credentials" in message:
        return True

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
