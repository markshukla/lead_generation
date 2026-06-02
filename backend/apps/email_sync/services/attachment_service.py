
"""
LinkedIn Attachment Parser Service
Parses CSV/Excel files from emails and saves rows to LinkedInRawData.
"""
import io
import logging
import os
from typing import Callable, Iterable, Optional

import pandas as pd

from apps.email_sync.constants import LINKEDIN_ATTACHMENT_EXTENSIONS
from apps.email_sync.models import LinkedInRawData
from core.s3_helper import ALLOWED_ATTACHMENT_TYPES, mark_attachment_uploaded, upload_attachment_to_s3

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
        """Upload allowed attachments via s3_helper, then parse LinkedIn exports."""
        ext = _normalize_extension(name)
        if ext not in ALLOWED_ATTACHMENT_TYPES:
            return

        s3_url = upload_attachment_to_s3(file_bytes, name)
        if s3_url:
            mark_attachment_uploaded(email_log, att_id, s3_url)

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
            try:
                file_bytes = get_bytes(item)
            except Exception as exc:
                logger.exception("[%s] Failed to fetch attachment %s: %s", provider_label, name, exc)
                continue

            if not file_bytes:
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
    def _load_dataframe(file_content: bytes, file_name: str) -> Optional[pd.DataFrame]:
        """Load DataFrame from CSV or Excel bytes"""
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
