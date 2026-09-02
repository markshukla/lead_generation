"""
Inline file streaming helpers for authenticated preview endpoints.

Handles missing FileField values and missing storage objects with HTTP 404
instead of propagating storage backend exceptions as HTTP 500.
"""

from __future__ import annotations

import logging
import mimetypes
import os
from typing import Any

from django.core.exceptions import SuspiciousOperation
from django.http import FileResponse, Http404

from core.s3_helper import inferred_response_content_type
from core.storage_errors import StorageConfigurationError, StorageObjectNotFoundError, is_storage_configuration_error

logger = logging.getLogger(__name__)

_STORAGE_NOT_FOUND_ERRORS = frozenset({"404", "NoSuchKey", "NotFound"})


def _storage_backend_label(storage) -> str:
    return storage.__class__.__name__


def _field_storage_name(file_field) -> str:
    return str(getattr(file_field, "name", "") or "").strip()


def storage_file_exists(file_field) -> bool:
    """Return True when the FileField has a name and storage reports the object exists."""
    name = _field_storage_name(file_field)
    if not name:
        return False
    try:
        return bool(file_field.storage.exists(name))
    except Exception as exc:
        if is_storage_configuration_error(exc):
            raise StorageConfigurationError() from exc
        logger.warning(
            "File existence check failed",
            extra={
                "file_name": name,
                "storage": _storage_backend_label(file_field.storage),
            },
            exc_info=True,
        )
        return False


def _is_storage_not_found_error(exc: BaseException) -> bool:
    if isinstance(exc, (FileNotFoundError, StorageObjectNotFoundError)):
        return True
    if isinstance(exc, OSError) and getattr(exc, "errno", None) == 2:
        return True
    try:
        from botocore.exceptions import ClientError
    except ImportError:
        ClientError = ()  # type: ignore[misc, assignment]
    if isinstance(exc, ClientError):
        code = str(exc.response.get("Error", {}).get("Code", ""))
        return code in _STORAGE_NOT_FOUND_ERRORS
    return False


def _log_missing_file(
    *,
    reason: str,
    log_context: dict[str, Any],
    file_name: str,
    storage_label: str,
) -> None:
    logger.warning(
        "File preview unavailable | reason=%s | resource=%s | resource_id=%s | user_id=%s | "
        "storage=%s | file=%s",
        reason,
        log_context.get("resource"),
        log_context.get("resource_id"),
        log_context.get("user_id"),
        storage_label,
        file_name or "-",
    )


def build_inline_file_response(
    file_field,
    *,
    default_basename: str = "file",
    download_basename: str | None = None,
    not_found_message: str | None = None,
    empty_field_message: str = "File not found.",
    missing_storage_message: str = "File no longer exists in storage.",
    log_context: dict[str, Any] | None = None,
) -> FileResponse:
    """
    Stream a ``FileField`` inline (preview) with appropriate content type.

    Raises ``Http404`` when the field is empty or the backing storage object
    is missing. Unexpected storage errors are re-raised.
    """
    if not_found_message is not None:
        empty_field_message = not_found_message

    ctx = dict(log_context or {})
    file_name = _field_storage_name(file_field)
    storage_label = _storage_backend_label(file_field.storage) if file_field else "unknown"

    if not file_field or not file_name:
        _log_missing_file(
            reason="empty_field",
            log_context=ctx,
            file_name=file_name,
            storage_label=storage_label,
        )
        raise Http404(empty_field_message)

    if not storage_file_exists(file_field):
        _log_missing_file(
            reason="missing_in_storage",
            log_context=ctx,
            file_name=file_name,
            storage_label=storage_label,
        )
        raise Http404(missing_storage_message)

    basename = download_basename or os.path.basename(file_name) or default_basename
    content_type = inferred_response_content_type(file_field)
    if not content_type:
        content_type, _ = mimetypes.guess_type(basename)
    content_type = content_type or "application/octet-stream"

    try:
        file_handle = file_field.open("rb")
    except SuspiciousOperation:
        raise
    except Exception as exc:
        if _is_storage_not_found_error(exc):
            _log_missing_file(
                reason="open_not_found",
                log_context=ctx,
                file_name=file_name,
                storage_label=storage_label,
            )
            raise Http404(missing_storage_message) from exc
        if is_storage_configuration_error(exc):
            raise StorageConfigurationError() from exc
        raise

    response = FileResponse(file_handle, content_type=content_type, as_attachment=False)
    response["Content-Disposition"] = f'inline; filename="{basename}"'
    return response
