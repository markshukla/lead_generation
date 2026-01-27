"""
AWS S3 Helper Module
Handles all S3 upload operations with retry logic and proper error handling.
"""
import boto3
import os
import uuid
import logging
from datetime import datetime
from typing import Optional
from django.conf import settings
from botocore.exceptions import ClientError

logger = logging.getLogger(__name__)

# Load allowed types safely
ALLOWED_ATTACHMENT_TYPES = getattr(
    settings, 
    "ALLOWED_ATTACHMENT_TYPES", 
    {".pdf", ".csv", ".xlsx", ".xls"}
)

# S3 configuration validation
def validate_s3_config():
    """Validate S3 configuration on module load"""
    required = ["AWS_STORAGE_BUCKET_NAME", "AWS_S3_REGION_NAME"]
    if not getattr(settings, "USE_IAM_ROLE", False): 
        required.extend(["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"])

    missing = [key for key in required if not getattr(settings, key, None)]
    if missing:
        raise ValueError(f"Missing S3 configuration: {', '.join(missing)}")

validate_s3_config()

def get_s3_client():
    """
    Returns configured S3 client.
    """

    if getattr(settings, "AWS_ACCESS_KEY_ID", None):
        return boto3.client(
            "s3",
            aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
            aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
            region_name=settings.AWS_S3_REGION_NAME
        )
  
    return boto3.client("s3", region_name=settings.AWS_S3_REGION_NAME)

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

    s3_client = get_s3_client()
    bucket_name = settings.AWS_STORAGE_BUCKET_NAME

    
    now = datetime.utcnow()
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
            att["uploaded_at"] = datetime.utcnow().isoformat()
            updated = True
            break

    if updated:
        email_log.attachments = attachments
        email_log.save(update_fields=["attachments"])
        logger.info(f"✅ Updated metadata for EmailLog {email_log.id}")
        return True
    
    return False
