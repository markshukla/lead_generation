"""
Gmail Email Service
===================
Implements BaseEmailService to fetch and parse emails from Google Workspace/Gmail.
"""

import logging
import re
import base64
from datetime import datetime
from email.utils import parsedate_to_datetime
from typing import Any, Dict, List, Optional, Tuple

from django.conf import settings
from django.utils import timezone

from apps.leads import selectors as lead_selectors
from apps.email_sync.services.base_service import BaseEmailService
from apps.email_sync.providers.gmail_client import GmailAPIClient
from apps.email_sync.services.attachment_service import AttachmentParserService
from core.enums import DirectionChoice, EmailProviderChoice
from core.s3_helper import upload_attachment_to_s3, mark_attachment_uploaded, ALLOWED_ATTACHMENT_TYPES

logger = logging.getLogger(__name__)

class GmailService(BaseEmailService):
    provider_name = EmailProviderChoice.GMAIL

    def __init__(self, user, direction=DirectionChoice.INBOUND):
        self.user = user
        self.direction = direction
        
        access_token = getattr(user, 'gmail_access_token', None)
        refresh_token = getattr(user, 'gmail_refresh_token', None)

        if not refresh_token:
            raise ValueError(
                f"User {user.id} does not have Gmail OAuth tokens configured. "
                "Connect Gmail first: GET /emails/gmail/connect/ then visit the returned auth_url."
            )

        self.client = GmailAPIClient(
            access_token=access_token or None,
            refresh_token=refresh_token,
            client_id=settings.GOOGLE_CLIENT_ID,
            client_secret=settings.GOOGLE_CLIENT_SECRET
        )

    def fetch_emails(self, label_ids=None, max_pages=None) -> List[Dict[str, Any]]:
        """Yields raw email payloads from Gmail."""
        max_pages = max_pages or getattr(settings, 'DEFAULT_SYNC_MAX_PAGES', 5)
        label_ids = label_ids or ['INBOX']
        
        # We need to exhaust the generator since BaseEmailChannel loops over it
        # Or we can just return the generator directly if we change fetch_emails signature.
        # But returning a list or generator works.
        return self.client.fetch_message_stream(label_ids, max_pages)

    def parse_payload(self, raw_payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        message_id = raw_payload.get("id")
        if not message_id:
            return None

        payload = raw_payload.get("payload", {})
        headers = {h['name'].lower(): h['value'] for h in payload.get("headers", [])}

        sender_raw = headers.get('from', '')
        clean_sender = self._extract_email_address(sender_raw)
        
        if not clean_sender:
            return None

        body_text, body_html, attachments_meta = self._parse_payload_parts(payload)
        sent_at = self._parse_date(headers.get('date'))
        
        max_body = getattr(settings, 'MAX_EMAIL_BODY_LENGTH', 50000)

        # BaseService will handle grabbing the Lead and saving
        # But wait, BaseService doesn't know about user or direction or attachments natively
        # So we return the dict mapped exactly to EmailLog fields
        
        lead = lead_selectors.get_lead_by_email(email=clean_sender)

        return {
            "user": self.user,
            "lead": lead,
            "message_id": message_id,
            "direction": self.direction,
            "sender": clean_sender,
            "recipient": headers.get('to', ''),
            "cc": headers.get('cc', ''),
            "bcc": headers.get('bcc', ''),
            "subject": headers.get('subject', '(No Subject)')[:255],
            "body_text": body_text[:max_body] if body_text else "",
            "body_html": body_html[:max_body] if body_html else "",
            "attachments": attachments_meta,
            "sent_at": sent_at,
        }

    def process_email(self, parsed_data: Dict[str, Any]) -> tuple[Any, bool]:
        # Override process_email to handle attachments AFTER creation
        email_log, created = super().process_email(parsed_data)
        if email_log and isinstance(email_log.attachments, list) and email_log.attachments:
            self._process_attachments(email_log, email_log.message_id, email_log.attachments)
        return email_log, created

    def send_email(self, recipient: str, subject: str, body: str, **kwargs) -> bool:
        # TODO: Implement Gmail API send email
        return False

    def _process_attachments(self, email_log, message_id, attachments_meta):
        """Downloads, uploads to S3, and parses relevant attachments."""
        for att in attachments_meta:
            name, att_id = att['name'], att['id']
            ext = name.split('.')[-1].lower() if '.' in name else ''
            
            if f".{ext}" not in ALLOWED_ATTACHMENT_TYPES:
                continue

            file_bytes = self.client.fetch_attachment_bytes(message_id, att_id)
            if not file_bytes:
                continue

            s3_url = upload_attachment_to_s3(file_bytes, name)
            if s3_url:
                mark_attachment_uploaded(email_log, att_id, s3_url)

            if f".{ext}" in {".csv", ".xlsx", ".xls"}:
                try:
                    AttachmentParserService.process_linkedin_attachment(email_log, file_bytes, name)
                except Exception as e:
                    logger.error(f"[GmailService] LinkedIn parse failed for {name}: {e}")

    def _parse_payload_parts(self, payload):
        """Recursively parses Gmail multipart payloads."""
        body_text, body_html, attachments = "", "", []
        parts = payload.get('parts', [payload]) if payload.get('parts') else [payload]

        for part in parts:
            mime_type = part.get('mimeType')
            filename = part.get('filename')
            body = part.get('body', {})
            data = body.get('data')
            attachment_id = body.get('attachmentId')

            if data:
                padded_data = data + "=" * ((4 - len(data) % 4) % 4)
                decoded = base64.urlsafe_b64decode(padded_data).decode('utf-8', errors='ignore')
                if mime_type == 'text/plain':
                    body_text += decoded
                elif mime_type == 'text/html':
                    body_html += decoded
            
            if filename and attachment_id:
                attachments.append({
                    "id": attachment_id,
                    "name": filename,
                    "size": body.get('size', 0),
                    "content_type": mime_type,
                    "stored_path": None
                })
                
            if 'parts' in part:
                sub_body, sub_html, sub_attachments = self._parse_payload_parts(part)
                body_text += sub_body
                body_html += sub_html
                attachments.extend(sub_attachments)

        return body_text, body_html, attachments

    def _extract_email_address(self, raw_string):
        """Extracts just the email from a 'Name <email@domain.com>' string."""
        match = re.search(r'<([^>]+)>', raw_string)
        return match.group(1).strip() if match else raw_string.strip()

    def _parse_date(self, date_str):
        """Safely parses RFC 2822 dates."""
        if not date_str:
            return timezone.now()
        try:
            return parsedate_to_datetime(date_str)
        except Exception:
            return timezone.now()
