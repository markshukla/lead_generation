"""Shared storage helpers with S3 compatibility preserved."""

from __future__ import annotations

import logging
import mimetypes
import os
from datetime import UTC, datetime
from typing import Optional
from urllib.parse import urlparse, unquote

import boto3
from botocore.exceptions import ClientError
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.utils import timezone

from core.storage_errors import StorageConfigurationError, is_storage_configuration_error
from core.storage_paths import build_dated_storage_path

logger = logging.getLogger(__name__)

ALLOWED_ATTACHMENT_TYPES = getattr(
    settings,
    "ALLOWED_ATTACHMENT_TYPES",
    {".pdf", ".csv", ".xlsx", ".xls"},
)

_s3_config_validated = False


def _s3_setting(name: str, default=None):
    value = getattr(settings, name, None)
    if value not in (None, ""):
        return value
    return os.environ.get(name, default)


def _storage_backend() -> str:
    if getattr(settings, "USE_S3", False):
        return "s3"
    if getattr(settings, "USE_LOCAL_MEDIA", False):
        return "local"
    return "supabase"


def _get_supabase_helper():
    from core import supabase_helper

    return supabase_helper


def _build_attachment_relative_path(original_filename: str, folder_prefix: str = "attachments") -> str:
    return build_dated_storage_path(folder_prefix, original_filename)


def validate_s3_config() -> None:
    """Validate S3 configuration when S3 storage is enabled."""
    required = ["AWS_STORAGE_BUCKET_NAME", "AWS_S3_REGION_NAME"]
    if not getattr(settings, "USE_IAM_ROLE", False):
        required.extend(["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"])

    missing = [key for key in required if not _s3_setting(key)]
    if missing:
        raise ValueError(f"Missing S3 configuration: {', '.join(missing)}")


def _ensure_s3_config_validated() -> None:
    global _s3_config_validated
    if _s3_config_validated or _storage_backend() != "s3":
        return
    try:
        validate_s3_config()
    except ValueError as exc:
        raise StorageConfigurationError() from exc
    _s3_config_validated = True


def get_s3_client():
    """Return a configured boto3 S3 client."""
    _ensure_s3_config_validated()

    access_key = _s3_setting("AWS_ACCESS_KEY_ID")
    secret_key = _s3_setting("AWS_SECRET_ACCESS_KEY")
    region = _s3_setting("AWS_S3_REGION_NAME")

    if access_key:
        return boto3.client(
            "s3",
            aws_access_key_id=access_key,
            aws_secret_access_key=secret_key,
            region_name=region,
        )

    return boto3.client("s3", region_name=region)


def extract_s3_key(file_or_path) -> Optional[str]:
    """Normalize FieldFile / legacy S3 URL / Supabase URL / path into a storage key."""
    if not file_or_path:
        return None

    if hasattr(file_or_path, "name") and getattr(file_or_path, "name", None):
        raw_name = str(file_or_path.name)
        return _get_supabase_helper().strip_public_media_prefix(raw_name)

    raw = str(file_or_path).strip()
    if not raw:
        return None

    if raw.startswith("/media/"):
        return raw[len("/media/") :]

    if raw.startswith(("http://", "https://")) and "supabase" in raw and "/storage/v1/object/" in raw:
        return _get_supabase_helper().extract_storage_key(raw)

    if raw.startswith(("http://", "https://")):
        parsed = urlparse(raw)
        path = unquote(parsed.path.lstrip("/"))
        media_prefix = str(getattr(settings, "PUBLIC_MEDIA_LOCATION", "media") or "").strip("/")
        if media_prefix and path.startswith(f"{media_prefix}/"):
            return path[len(media_prefix) + 1 :]
        return path

    return _get_supabase_helper().strip_public_media_prefix(raw)


def inferred_response_content_type(file_or_path) -> Optional[str]:
    """
    Best-effort MIME for private URL generation and preview responses.
    """
    name = None
    if hasattr(file_or_path, "name") and getattr(file_or_path, "name", None):
        name = str(file_or_path.name)
    elif file_or_path:
        name = str(file_or_path)
    if not name:
        return None
    guessed, _ = mimetypes.guess_type(name)
    if guessed and guessed != "application/octet-stream":
        return guessed
    lower = name.lower()
    if lower.endswith(".pdf"):
        return "application/pdf"
    if lower.endswith(".docx"):
        return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    if lower.endswith(".doc"):
        return "application/msword"
    if lower.endswith(".txt"):
        return "text/plain"
    return guessed


def build_private_file_url(file_or_path, request=None, expires_in: int = 3600) -> Optional[str]:
    """
    Return a URL suitable for client preview/download.
    """
    if not file_or_path:
        return None

    if getattr(settings, "USE_S3", False):
        key = extract_s3_key(file_or_path)
        if not key:
            return None
        try:
            bucket_name = _s3_setting("AWS_STORAGE_BUCKET_NAME")
            params = {
                "Bucket": bucket_name,
                "Key": key,
                "ResponseContentDisposition": "inline",
            }
            ctype = inferred_response_content_type(file_or_path)
            if ctype:
                params["ResponseContentType"] = ctype
            return get_s3_client().generate_presigned_url(
                "get_object",
                Params=params,
                ExpiresIn=expires_in,
            )
        except ClientError as exc:
            if is_storage_configuration_error(exc):
                raise StorageConfigurationError() from exc
            logger.error("Failed to generate S3 presigned URL for %s: %s", key, exc)
            try:
                return file_or_path.url
            except Exception:
                return None

    if not getattr(settings, "USE_LOCAL_MEDIA", False):
        storage_key = extract_s3_key(file_or_path)
        if storage_key:
            return _get_supabase_helper().generate_signed_private_url(
                storage_key,
                expires_in=expires_in,
            )
        return None

    try:
        if hasattr(file_or_path, "url"):
            url = file_or_path.url
        else:
            raw = extract_s3_key(file_or_path)
            url = default_storage.url(raw) if raw else None
    except Exception:
        return None

    if request and url and not url.startswith(("http://", "https://")):
        return request.build_absolute_uri(url)
    return url


def _upload_attachment_local(file_bytes: bytes, original_filename: str, folder_prefix: str = "attachments") -> Optional[str]:
    relative_path = _build_attachment_relative_path(original_filename, folder_prefix=folder_prefix)
    try:
        saved_name = default_storage.save(relative_path, ContentFile(file_bytes))
    except Exception as exc:
        if is_storage_configuration_error(exc):
            raise StorageConfigurationError() from exc
        logger.exception("Local storage upload failed for %s: %s", original_filename, exc)
        return None
    return saved_name


def upload_attachment_to_s3(
    file_bytes: bytes,
    original_filename: str,
    max_retries: int = 3,
) -> Optional[str]:
    """
    Upload file bytes using the configured storage backend.

    The function name is preserved for backwards compatibility with existing
    imports, but it now routes to S3, Supabase, or local storage.
    """
    if not file_bytes:
        logger.warning("Empty file bytes provided, skipping upload")
        return None

    backend = _storage_backend()
    if backend == "supabase":
        return _get_supabase_helper().upload_attachment_to_supabase(
            file_bytes,
            original_filename,
            max_retries=max_retries,
        )
    if backend == "local":
        return _upload_attachment_local(file_bytes, original_filename)

    s3_client = get_s3_client()
    bucket_name = _s3_setting("AWS_STORAGE_BUCKET_NAME")
    region = _s3_setting("AWS_S3_REGION_NAME")
    filename = os.path.basename(original_filename)
    s3_key = _build_attachment_relative_path(original_filename)

    for attempt in range(1, max_retries + 1):
        try:
            logger.info(
                "S3 upload started filename=%s key=%s bytes=%s attempt=%s",
                filename,
                s3_key,
                len(file_bytes),
                attempt,
            )
            s3_client.put_object(
                Bucket=bucket_name,
                Key=s3_key,
                Body=file_bytes,
                ContentType="application/octet-stream",
            )

            s3_url = f"https://{bucket_name}.s3.{region}.amazonaws.com/{s3_key}"
            logger.info("S3 upload success: %s -> %s", filename, s3_key)
            return s3_url

        except ClientError as exc:
            error_code = exc.response.get("Error", {}).get("Code", "Unknown")
            if attempt < max_retries and error_code in ["RequestTimeout", "503"]:
                logger.warning("S3 retry %s/%s: %s", attempt, max_retries, error_code)
                continue
            if is_storage_configuration_error(exc):
                raise StorageConfigurationError() from exc
            logger.error("S3 upload failed for %s: %s", filename, exc)
            return None
        except Exception as exc:
            logger.exception("Unexpected S3 error for %s: %s", filename, exc)
            return None

    return None


def mark_attachment_uploaded(email_log, attachment_id: str, storage_path: str) -> bool:
    """Update attachment metadata in EmailLog with a stored path/key."""
    if not email_log.attachments:
        return False

    attachments = list(email_log.attachments)
    updated = False

    for att in attachments:
        if att.get("id") == attachment_id:
            att["stored_path"] = storage_path
            att["uploaded_at"] = datetime.now(UTC).replace(tzinfo=None).isoformat()
            updated = True
            break

    if updated:
        email_log.attachments = attachments
        email_log.save(update_fields=["attachments"])
        logger.info("Updated metadata for EmailLog %s", email_log.id)
        return True

    return False
