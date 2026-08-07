"""
AWS S3 Helper Module
Handles all S3 upload operations with retry logic and proper error handling.
"""
import boto3
import os
import uuid
import logging
import mimetypes
from datetime import UTC, datetime
from typing import Optional
from urllib.parse import urlparse, unquote
from django.conf import settings
from django.utils import timezone
from botocore.exceptions import ClientError

from core.storage_errors import StorageConfigurationError, is_storage_configuration_error

logger = logging.getLogger(__name__)

# Load allowed types safely
ALLOWED_ATTACHMENT_TYPES = getattr(
    settings, 
    "ALLOWED_ATTACHMENT_TYPES", 
    {".pdf", ".csv", ".xlsx", ".xls"}
)

_s3_config_validated = False


def validate_s3_config() -> None:
    """Validate S3 configuration when S3 storage is enabled."""
    required = ["AWS_STORAGE_BUCKET_NAME", "AWS_S3_REGION_NAME"]
    if not getattr(settings, "USE_IAM_ROLE", False):
        required.extend(["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"])

    missing = [key for key in required if not getattr(settings, key, None)]
    if missing:
        raise ValueError(f"Missing S3 configuration: {', '.join(missing)}")


def _ensure_s3_config_validated() -> None:
    global _s3_config_validated
    if _s3_config_validated or not getattr(settings, "USE_S3", False):
        return
    validate_s3_config()
    _s3_config_validated = True


def get_s3_client():
    """
    Returns configured S3 client.
    """
    _ensure_s3_config_validated()

    if getattr(settings, "AWS_ACCESS_KEY_ID", None):
        return boto3.client(
            "s3",
            aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
            aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
            region_name=settings.AWS_S3_REGION_NAME
        )
  
    return boto3.client("s3", region_name=settings.AWS_S3_REGION_NAME)


def extract_s3_key(file_or_path) -> Optional[str]:
    """
    Normalize a Django FieldFile / S3 URL / plain key into an S3 object key.
    """
    if not file_or_path:
        return None

    if hasattr(file_or_path, "name") and getattr(file_or_path, "name", None):
        return str(file_or_path.name)

    raw = str(file_or_path).strip()
    if not raw:
        return None

    if raw.startswith("http://") or raw.startswith("https://"):
        parsed = urlparse(raw)
        path = unquote(parsed.path.lstrip("/"))
        media_prefix = getattr(settings, "PUBLIC_MEDIA_LOCATION", "media").strip("/")
        if media_prefix and path.startswith(f"{media_prefix}/"):
            return path[len(media_prefix) + 1 :]
        return path

    return raw.lstrip("/")


def inferred_response_content_type(file_or_path) -> Optional[str]:
    """
    Best-effort MIME for S3 presigned GET overrides.

    Fixes legacy objects stored as application/octet-stream by forcing a viewer hint
    from the filename (e.g. .pdf → application/pdf).
    """
    name = None
    if hasattr(file_or_path, "name") and getattr(file_or_path, "name", None):
        name = str(file_or_path.name)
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

    - On S3: generate a presigned GET URL for private objects.
    - On local storage: return the file URL (absolute if request is available).
    """
    if not file_or_path:
        return None

    if getattr(settings, "USE_S3", False):
        _ensure_s3_config_validated()
        key = extract_s3_key(file_or_path)
        if not key:
            return None
        try:
            params = {
                "Bucket": settings.AWS_STORAGE_BUCKET_NAME,
                "Key": key,
                # Prefer inline display in browsers (iframe / new tab) over forced download.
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

    try:
        url = file_or_path.url if hasattr(file_or_path, "url") else str(file_or_path)
    except Exception:
        return None

    if request and url and not url.startswith(("http://", "https://")):
        return request.build_absolute_uri(url)
    return url

def upload_attachment_to_s3(
    file_bytes: bytes,
    original_filename: str,
    max_retries: int = 3
) -> Optional[str]:
    """
    Upload file bytes to S3 with organized folder structure.
    """
    if not file_bytes:
        logger.warning("Empty file bytes provided, skipping upload")
        return None

    _ensure_s3_config_validated()
    s3_client = get_s3_client()
    bucket_name = settings.AWS_STORAGE_BUCKET_NAME

    
    now = timezone.now()
    unique_id = str(uuid.uuid4())[:8]
    filename = os.path.basename(original_filename)
    
    s3_key = (
        f"attachments/{now.year}/"
        f"{now.month:02d}/"
        f"{now.day:02d}/"
        f"{unique_id}_{filename}"
    )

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
                # ServerSideEncryption='AES256' # Optional if bucket has default encryption
            )
            
            s3_url = f"https://{bucket_name}.s3.{settings.AWS_S3_REGION_NAME}.amazonaws.com/{s3_key}"
            logger.info(f"✅ S3 upload success: {filename} -> {s3_key}")
            return s3_url
            
        except ClientError as e:
            error_code = e.response.get('Error', {}).get('Code', 'Unknown')
            if attempt < max_retries and error_code in ['RequestTimeout', '503']:
                logger.warning(f"S3 retry {attempt}/{max_retries}: {error_code}")
                continue
            else:
                logger.error(f"❌ S3 upload failed for {filename}: {e}")
                return None
        except Exception as e:
            logger.exception(f"❌ Unexpected S3 error for {filename}: {e}")
            return None

def mark_attachment_uploaded(email_log, attachment_id: str, s3_url: str) -> bool:
    """Update attachment entry in EmailLog"""
    if not email_log.attachments:
        return False

    attachments = list(email_log.attachments)
    updated = False

    for att in attachments:
        if att.get("id") == attachment_id:
            att["stored_path"] = s3_url
            att["uploaded_at"] = datetime.now(UTC).replace(tzinfo=None).isoformat()
            updated = True
            break

    if updated:
        email_log.attachments = attachments
        email_log.save(update_fields=["attachments"])
        logger.info(f"✅ Updated metadata for EmailLog {email_log.id}")
        return True
    
    return False
