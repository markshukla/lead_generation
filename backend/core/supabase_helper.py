"""
Supabase Storage helper functions.

Keeps storage-provider-specific logic out of business services and mirrors the
existing responsibilities of ``core.s3_helper`` for the Supabase backend.
"""

from __future__ import annotations

import logging
import mimetypes
import os
from datetime import UTC, datetime
from io import BytesIO
from typing import Optional
from urllib.parse import urlparse, unquote

from django.conf import settings

from core.storage_errors import StorageConfigurationError, StorageObjectNotFoundError
from core.storage_key_utils import encode_object_key_for_api
from core.storage_paths import build_dated_storage_path

try:
    from storage3 import SyncStorageClient
except ImportError:  # pragma: no cover - covered via runtime/config guard
    SyncStorageClient = None  # type: ignore[assignment,misc]

logger = logging.getLogger(__name__)

_supabase_config_validated = False
_client_cache: tuple[str, str, object] | None = None


def validate_supabase_config() -> None:
    required = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_STORAGE_BUCKET"]
    missing = [key for key in required if not getattr(settings, key, None)]
    if missing:
        raise ValueError(f"Missing Supabase configuration: {', '.join(missing)}")


def _ensure_supabase_config_validated() -> None:
    global _supabase_config_validated
    if _supabase_config_validated:
        return
    try:
        validate_supabase_config()
    except ValueError as exc:
        raise StorageConfigurationError("File storage is unavailable. Check your Supabase configuration.") from exc
    _supabase_config_validated = True


def _supabase_storage_url() -> str:
    base_url = str(getattr(settings, "SUPABASE_URL", "") or "").rstrip("/")
    return f"{base_url}/storage/v1/"


def _supabase_storage_headers() -> dict[str, str]:
    service_role_key = str(getattr(settings, "SUPABASE_SERVICE_ROLE_KEY", "") or "")
    return {
        "Authorization": f"Bearer {service_role_key}",
        "apikey": service_role_key,
    }


def get_supabase_client():
    global _client_cache

    _ensure_supabase_config_validated()
    if SyncStorageClient is None:
        raise StorageConfigurationError("Supabase storage dependency is not installed.")

    cache_key = (
        _supabase_storage_url(),
        str(getattr(settings, "SUPABASE_SERVICE_ROLE_KEY", "") or ""),
    )
    if _client_cache and _client_cache[:2] == cache_key:
        return _client_cache[2]

    try:
        client = SyncStorageClient(cache_key[0], _supabase_storage_headers())
    except Exception as exc:
        raise _map_supabase_exception(exc) from exc

    _client_cache = (cache_key[0], cache_key[1], client)
    return client


def _supabase_bucket_name() -> str:
    bucket = str(getattr(settings, "SUPABASE_STORAGE_BUCKET", "") or "").strip()
    if not bucket:
        raise StorageConfigurationError("File storage is unavailable. Check your Supabase configuration.")
    return bucket


def _public_media_prefix() -> str:
    return str(getattr(settings, "PUBLIC_MEDIA_LOCATION", "media") or "").strip("/ ")


def build_object_key(name: str) -> str:
    raw = str(name or "").strip().lstrip("/")
    if not raw:
        return ""
    prefix = _public_media_prefix()
    if prefix and raw.startswith(f"{prefix}/"):
        return raw
    return f"{prefix}/{raw}" if prefix else raw


def strip_public_media_prefix(path: str) -> str:
    raw = str(path or "").strip().lstrip("/")
    prefix = _public_media_prefix()
    if prefix and raw.startswith(f"{prefix}/"):
        return raw[len(prefix) + 1 :]
    return raw


def _extract_supabase_object_path_from_url(raw: str) -> Optional[str]:
    parsed = urlparse(raw)
    segments = [segment for segment in parsed.path.split("/") if segment]
    if not segments:
        return None

    for marker in ("public", "sign", "authenticated"):
        if marker in segments:
            idx = segments.index(marker)
            if idx + 2 < len(segments):
                return "/".join(segments[idx + 2 :])

    path = unquote(parsed.path.lstrip("/"))
    bucket = str(getattr(settings, "SUPABASE_STORAGE_BUCKET", "") or "").strip()
    if bucket:
        bucket_prefix = f"{bucket}/"
        if path.startswith(bucket_prefix):
            return path[len(bucket_prefix) :]
    return None


def extract_storage_key(file_or_path) -> Optional[str]:
    if not file_or_path:
        return None

    if hasattr(file_or_path, "name") and getattr(file_or_path, "name", None):
        return strip_public_media_prefix(str(file_or_path.name))

    raw = str(file_or_path).strip()
    if not raw:
        return None

    if raw.startswith(("http://", "https://")):
        supabase_path = _extract_supabase_object_path_from_url(raw)
        if supabase_path is not None:
            return strip_public_media_prefix(unquote(supabase_path))
        return strip_public_media_prefix(unquote(urlparse(raw).path.lstrip("/")))

    if raw.startswith("/media/"):
        return raw[len("/media/") :]

    return strip_public_media_prefix(raw)


def inferred_response_content_type(file_or_path) -> Optional[str]:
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


def _storage_bucket():
    return get_supabase_client().from_(_supabase_bucket_name())


def _api_object_key(object_key: str) -> str:
    """Return percent-encoded object key for Supabase Storage HTTP API calls."""
    return encode_object_key_for_api(object_key)


def _exception_status_code(exc: BaseException) -> Optional[int]:
    for attr in ("status_code", "status", "code"):
        value = getattr(exc, attr, None)
        if isinstance(value, int):
            return value
        if isinstance(value, str) and value.isdigit():
            return int(value)
    return None


def _is_supabase_not_found_error(exc: BaseException) -> bool:
    status_code = _exception_status_code(exc)
    if status_code == 404:
        return True
    message = str(exc).lower()
    return "not found" in message or "no such file" in message


def _map_supabase_exception(exc: BaseException) -> BaseException:
    if isinstance(exc, StorageConfigurationError):
        return exc

    status_code = _exception_status_code(exc)
    message = str(exc).lower()
    if status_code in {401, 403}:
        return StorageConfigurationError("File storage is unavailable. Check your Supabase credentials.")
    if status_code in {400, 404} and ("bucket" in message or "storage" in message):
        return StorageConfigurationError("File storage is unavailable. Check your Supabase configuration.")
    if "invalid jwt" in message or "invalid api key" in message or "permission denied" in message:
        return StorageConfigurationError("File storage is unavailable. Check your Supabase credentials.")
    return exc


def generate_signed_private_url(file_or_path, expires_in: int = 3600) -> Optional[str]:
    relative_key = extract_storage_key(file_or_path)
    if not relative_key:
        return None

    object_key = build_object_key(relative_key)
    if not storage_file_exists(relative_key):
        logger.warning(
            "Supabase signed URL skipped: object not found storage_key=%s object_key=%s",
            relative_key,
            object_key,
        )
        return None

    api_key = _api_object_key(object_key)
    try:
        result = _storage_bucket().create_signed_url(api_key, expires_in)
    except Exception as exc:
        mapped = _map_supabase_exception(exc)
        if isinstance(mapped, StorageConfigurationError):
            raise mapped from exc
        if _is_supabase_not_found_error(exc):
            logger.warning(
                "Supabase signed URL failed: object not found storage_key=%s object_key=%s error=%s",
                relative_key,
                object_key,
                exc,
            )
            return None
        logger.error(
            "Failed to generate Supabase signed URL storage_key=%s object_key=%s error=%s",
            relative_key,
            object_key,
            exc,
        )
        return None

    if isinstance(result, str):
        signed_url = result
    elif isinstance(result, dict):
        signed_url = result.get("signedURL") or result.get("signed_url") or result.get("signedUrl")
    else:
        signed_url = getattr(result, "signedURL", None) or getattr(result, "signed_url", None)

    if not signed_url:
        return None
    if signed_url.startswith(("http://", "https://")):
        return signed_url

    base_url = str(getattr(settings, "SUPABASE_URL", "") or "").rstrip("/")
    if not base_url:
        raise StorageConfigurationError("File storage is unavailable. Check your Supabase configuration.")
    return f"{base_url}{signed_url if signed_url.startswith('/') else f'/{signed_url}'}"


def upload_bytes(
    file_bytes: bytes,
    name: str,
    *,
    content_type: str | None = None,
    upsert: bool = True,
) -> str:
    relative_key = strip_public_media_prefix(name)
    object_key = build_object_key(relative_key)
    if not object_key:
        raise ValueError("A storage key is required for upload.")

    options = {
        "content-type": content_type or "application/octet-stream",
        "upsert": "true" if upsert else "false",
    }
    try:
        _storage_bucket().upload(_api_object_key(object_key), file_bytes, file_options=options)
    except Exception as exc:
        mapped = _map_supabase_exception(exc)
        if isinstance(mapped, StorageConfigurationError):
            raise mapped from exc
        logger.error(
            "Supabase upload failed storage_key=%s object_key=%s error=%s",
            relative_key,
            object_key,
            exc,
        )
        raise
    return relative_key


def upload_attachment_to_supabase(
    file_bytes: bytes,
    original_filename: str,
    max_retries: int = 3,
    folder_prefix: str = "attachments",
) -> Optional[str]:
    if not file_bytes:
        logger.warning("Empty file bytes provided, skipping Supabase upload")
        return None

    filename = os.path.basename(original_filename)
    relative_key = build_dated_storage_path(folder_prefix, original_filename)
    content_type = mimetypes.guess_type(filename)[0] or "application/octet-stream"

    for attempt in range(1, max_retries + 1):
        try:
            logger.info(
                "Supabase upload started filename=%s key=%s bytes=%s attempt=%s",
                filename,
                relative_key,
                len(file_bytes),
                attempt,
            )
            return upload_bytes(file_bytes, relative_key, content_type=content_type, upsert=True)
        except StorageConfigurationError:
            raise
        except Exception as exc:
            if attempt < max_retries:
                logger.warning("Supabase retry %s/%s for %s", attempt, max_retries, filename)
                continue
            logger.error("Supabase upload failed for %s: %s", filename, exc)
            return None

    return None


def delete_file(file_or_path) -> bool:
    relative_key = extract_storage_key(file_or_path)
    if not relative_key:
        return False
    object_key = build_object_key(relative_key)
    try:
        _storage_bucket().remove([_api_object_key(object_key)])
        return True
    except Exception as exc:
        if _is_supabase_not_found_error(exc):
            return False
        mapped = _map_supabase_exception(exc)
        if isinstance(mapped, StorageConfigurationError):
            raise mapped from exc
        raise


def storage_file_exists(file_or_path) -> bool:
    relative_key = extract_storage_key(file_or_path)
    if not relative_key:
        return False
    object_key = build_object_key(relative_key)
    folder, _, filename = object_key.rpartition("/")
    api_folder = _api_object_key(folder) if folder else ""
    try:
        results = _storage_bucket().list(api_folder, {"search": filename})
    except Exception as exc:
        mapped = _map_supabase_exception(exc)
        if isinstance(mapped, StorageConfigurationError):
            raise mapped from exc
        return False

    entries = results or []
    for entry in entries:
        entry_name = entry.get("name") if isinstance(entry, dict) else None
        if entry_name == filename:
            return True
    return False


def download_file(file_or_path) -> bytes:
    relative_key = extract_storage_key(file_or_path)
    if not relative_key:
        raise StorageObjectNotFoundError("", "Missing storage key.")
    object_key = build_object_key(relative_key)
    try:
        data = _storage_bucket().download(_api_object_key(object_key))
    except Exception as exc:
        if _is_supabase_not_found_error(exc):
            raise StorageObjectNotFoundError(relative_key) from exc
        mapped = _map_supabase_exception(exc)
        if isinstance(mapped, StorageConfigurationError):
            raise mapped from exc
        logger.error(
            "Supabase download failed storage_key=%s object_key=%s error=%s",
            relative_key,
            object_key,
            exc,
        )
        raise

    if data is None:
        raise StorageObjectNotFoundError(relative_key)
    if isinstance(data, bytes):
        return data
    if hasattr(data, "read"):
        return data.read()
    return bytes(data)


def open_file(file_or_path):
    relative_key = extract_storage_key(file_or_path)
    data = download_file(relative_key)
    return BytesIO(data)


def get_file_size(file_or_path) -> Optional[int]:
    relative_key = extract_storage_key(file_or_path)
    if not relative_key:
        return None
    object_key = build_object_key(relative_key)
    folder, _, filename = object_key.rpartition("/")
    api_folder = _api_object_key(folder) if folder else ""
    try:
        results = _storage_bucket().list(api_folder, {"search": filename})
    except Exception as exc:
        mapped = _map_supabase_exception(exc)
        if isinstance(mapped, StorageConfigurationError):
            raise mapped from exc
        return None

    for entry in results or []:
        if isinstance(entry, dict) and entry.get("name") == filename:
            size = entry.get("metadata", {}).get("size")
            if size is None:
                size = entry.get("size")
            try:
                return int(size)
            except (TypeError, ValueError):
                return None
    return None


def mark_attachment_uploaded(email_log, attachment_id: str, storage_path: str) -> bool:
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
