
"""
LinkedIn Attachment Parser Service
Parses CSV/Excel files from emails and saves rows to LinkedInRawData.
"""
import io
import logging
import os
from typing import Callable, Iterable

from apps.email_sync.constants import LINKEDIN_ATTACHMENT_EXTENSIONS
from apps.email_sync.models import LinkedInRawData
from core.s3_helper import (
    ALLOWED_ATTACHMENT_TYPES,
    extract_s3_key,
    mark_attachment_uploaded,
    upload_attachment_to_s3,
)

logger = logging.getLogger(__name__)


def _normalize_extension(filename: str) -> str:
    ext = os.path.splitext(filename)[1].lower()
    if ext and not ext.startswith("."):
        ext = f".{ext}"
    return ext


class AttachmentParserService:
    SUPPORTED_FORMATS = LINKEDIN_ATTACHMENT_EXTENSIONS

    @staticmethod
    def process_email_attachment_bytes(
        email_log,
        att_id,
        name: str,
        file_bytes: bytes,
        *,
        provider_label: str,
    ) -> None:
        """Upload allowed attachments via the shared storage helper, then parse LinkedIn exports."""
        ext = _normalize_extension(name)
        logger.info(
            "[%s] Processing attachment email_log_id=%s att_id=%s name=%s ext=%s bytes=%s",
            provider_label,
            email_log.pk,
            att_id,
            name,
            ext,
            len(file_bytes) if file_bytes else 0,
        )
        if ext not in ALLOWED_ATTACHMENT_TYPES:
            logger.info(
                "[%s] Attachment skipped (unsupported type) email_log_id=%s name=%s ext=%s",
                provider_label,
                email_log.pk,
                name,
                ext,
            )
            return

        logger.info(
            "[%s] Attachment upload started email_log_id=%s att_id=%s name=%s",
            provider_label,
            email_log.pk,
            att_id,
            name,
        )
        uploaded_path = upload_attachment_to_s3(file_bytes, name)
        stored_path = extract_s3_key(uploaded_path) if uploaded_path else None
        if stored_path:
            logger.info(
                "[%s] Attachment upload completed email_log_id=%s att_id=%s path=%s",
                provider_label,
                email_log.pk,
                att_id,
                stored_path,
            )
            logger.info(
                "[%s] Database attachment update started email_log_id=%s att_id=%s",
                provider_label,
                email_log.pk,
                att_id,
            )
            saved = mark_attachment_uploaded(email_log, att_id, stored_path)
            if saved:
                logger.info(
                    "[%s] Database attachment update completed email_log_id=%s att_id=%s",
                    provider_label,
                    email_log.pk,
                    att_id,
                )
            else:
                logger.warning(
                    "[%s] Database attachment update failed (id not found) email_log_id=%s att_id=%s",
                    provider_label,
                    email_log.pk,
                    att_id,
                )
        else:
            logger.error(
                "[%s] Attachment upload failed email_log_id=%s att_id=%s name=%s",
                provider_label,
                email_log.pk,
                att_id,
                name,
            )

        if ext in LINKEDIN_ATTACHMENT_EXTENSIONS:
            try:
                AttachmentParserService.process_linkedin_attachment(email_log, file_bytes, name)
            except Exception as exc:
                logger.exception("[%s] LinkedIn parse failed for %s: %s", provider_label, name, exc)

    @staticmethod
    def process_email_attachment_items(
        email_log,
        items: Iterable[dict],
        *,
        provider_label: str,
        get_bytes: Callable[[dict], bytes | None],
    ) -> None:
        """Provider-agnostic loop: fetch bytes, then upload/parse each attachment."""
        for item in items:
            att_id = item.get("id")
            name = item.get("name") or "unnamed"
            if item.get("stored_path"):
                logger.info(
                    "[%s] Attachment already uploaded email_log_id=%s att_id=%s name=%s",
                    provider_label,
                    email_log.pk,
                    att_id,
                    name,
                )
                continue
            logger.info(
                "[%s] Attachment discovered email_log_id=%s att_id=%s name=%s",
                provider_label,
                email_log.pk,
                att_id,
                name,
            )
            try:
                file_bytes = get_bytes(item)
            except Exception as exc:
                logger.exception("[%s] Failed to fetch attachment %s: %s", provider_label, name, exc)
                continue

            if not file_bytes:
                logger.warning(
                    "[%s] Attachment download returned empty email_log_id=%s att_id=%s name=%s",
                    provider_label,
                    email_log.pk,
                    att_id,
                    name,
                )
                continue

            try:
                AttachmentParserService.process_email_attachment_bytes(
                    email_log,
                    att_id,
                    name,
                    file_bytes,
                    provider_label=provider_label,
                )
            except Exception as exc:
                logger.exception("[%s] Failed to process attachment %s: %s", provider_label, name, exc)

    @staticmethod
    def process_linkedin_attachment(
        email_log,
        file_content: bytes,
        file_name: str
    ) -> int:
        """
        Parse CSV/Excel file and save rows to LinkedInRawData.
        
        Args:
            email_log: EmailLog instance
            file_content: Raw file bytes
            file_name: Original filename
            
        Returns:
            Number of rows saved (0 if parsing failed)
        """
        logger.info(f"📊 Parsing LinkedIn data: {file_name} (EmailLog ID: {email_log.id})")

        try:
            import pandas as pd

            df = AttachmentParserService._load_dataframe(file_content, file_name)
            if df is None:
                return 0

            # Clean NaN values
            df = df.where(pd.notnull(df), "")
            
            # Bulk create records
            records_to_create = [
                LinkedInRawData(
                    source_email_log=email_log,
                    data=row.to_dict(),
                    is_processed=False,
                )
                for _, row in df.iterrows()
            ]

            if records_to_create:
                LinkedInRawData.objects.bulk_create(records_to_create, batch_size=500)
                logger.info(f"✅ Saved {len(records_to_create)} LinkedIn records from {file_name}")
                return len(records_to_create)
            else:
                logger.warning(f"⚠️ No data rows found in {file_name}")
                return 0

        except Exception as e:
            logger.exception(f"❌ Parse error for {file_name}: {e}")
            return 0

    @staticmethod
    def _load_dataframe(file_content: bytes, file_name: str):
        """Load DataFrame from CSV or Excel bytes"""
        import pandas as pd

        try:
            if file_name.endswith('.csv'):
                try:
                    return pd.read_csv(io.BytesIO(file_content), encoding='utf-8')
                except UnicodeDecodeError:
                    return pd.read_csv(io.BytesIO(file_content), encoding='ISO-8859-1')
            elif file_name.endswith(('.xls', '.xlsx')):
                return pd.read_excel(io.BytesIO(file_content))
            else:
                logger.warning(f"Unsupported file format: {file_name}")
                return None
        except Exception as e:
            logger.error(f"Failed to load DataFrame from {file_name}: {e}")
            return None
