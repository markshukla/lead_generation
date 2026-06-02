"""
Gmail Email Service
===================
Implements BaseEmailService to fetch and parse emails from Google Workspace/Gmail.
"""

import base64
import logging
import re
from email.utils import parsedate_to_datetime
from typing import Any, Dict, List, Optional

from django.conf import settings
from django.utils import timezone

from apps.leads import selectors as lead_selectors
from apps.email_sync.providers.gmail_client import GmailAPIClient
from apps.email_sync.services.attachment_service import AttachmentParserService
from apps.email_sync.services.base_service import BaseEmailService
from core.enums import DirectionChoice, EmailProviderChoice

logger = logging.getLogger(__name__)


class GmailService(BaseEmailService):
    provider_name = EmailProviderChoice.GMAIL

    def __init__(self, user, direction=DirectionChoice.INBOUND):
        self.user = user
        self.direction = direction

        access_token = getattr(user, "gmail_access_token", None)
        refresh_token = getattr(user, "gmail_refresh_token", None)

        if not refresh_token:
            raise ValueError(
                f"User {user.id} does not have Gmail OAuth tokens configured. "
                "Connect Gmail first: GET /emails/gmail/connect/ then visit the returned auth_url."
            )

        self.client = GmailAPIClient(
            access_token=access_token or None,
            refresh_token=refresh_token,
            client_id=settings.GOOGLE_CLIENT_ID,
            client_secret=settings.GOOGLE_CLIENT_SECRET,
        )

    def fetch_emails(self, label_ids=None, max_pages=None):
        max_pages = max_pages or getattr(settings, "DEFAULT_SYNC_MAX_PAGES", 5)
        label_ids = label_ids or ["INBOX"]
        return self.client.fetch_message_stream(label_ids, max_pages)

    def parse_payload(self, raw_payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        message_id = raw_payload.get("id")
        if not message_id:
            return None

        payload = raw_payload.get("payload", {})
        headers = {h["name"].lower(): h["value"] for h in payload.get("headers", [])}

        sender_raw = headers.get("from", "")
        clean_sender = self._extract_email_address(sender_raw)
        if not clean_sender:
            return None

        body_text, body_html, attachments_meta = self._parse_payload_parts(payload)
        sent_at = self._parse_date(headers.get("date"))
        max_body = getattr(settings, "MAX_EMAIL_BODY_LENGTH", 50_000)
        lead = lead_selectors.get_lead_by_email(email=clean_sender)

        return {
            "user": self.user,
            "lead": lead,
            "message_id": message_id,
            "direction": self.direction,
            "sender": clean_sender,
            "recipient": headers.get("to", ""),
            "cc": headers.get("cc", ""),
            "bcc": headers.get("bcc", ""),
            "subject": headers.get("subject", "(No Subject)")[:255],
            "body_text": body_text[:max_body] if body_text else "",
            "body_html": body_html[:max_body] if body_html else "",
            "attachments": attachments_meta,
            "sent_at": sent_at,
        }

    def process_email(self, parsed_data: Dict[str, Any]):
        email_log, created = super().process_email(parsed_data)
        if email_log and isinstance(email_log.attachments, list) and email_log.attachments:
            self._process_attachments(email_log, email_log.message_id, email_log.attachments)
        return email_log, created

    def send_email(self, recipient: str, subject: str, body: str, **kwargs) -> bool:
        return False

    def _process_attachments(self, email_log, message_id, attachments_meta):
        def _get_bytes(att):
            return self.client.fetch_attachment_bytes(message_id, att["id"])

        AttachmentParserService.process_email_attachment_items(
            email_log,
            attachments_meta,
            provider_label="GmailService",
            get_bytes=_get_bytes,
        )

    def _parse_payload_parts(self, payload):
        body_text, body_html, attachments = "", "", []
        parts = payload.get("parts", [payload]) if payload.get("parts") else [payload]

        for part in parts:
            mime_type = part.get("mimeType")
            filename = part.get("filename")
            body = part.get("body", {})
            data = body.get("data")
            attachment_id = body.get("attachmentId")

            if data:
                padded_data = data + "=" * ((4 - len(data) % 4) % 4)
                decoded = base64.urlsafe_b64decode(padded_data).decode("utf-8", errors="ignore")
                if mime_type == "text/plain":
                    body_text += decoded
                elif mime_type == "text/html":
                    body_html += decoded

            if filename and attachment_id:
                attachments.append(
                    {
                        "id": attachment_id,
                        "name": filename,
                        "size": body.get("size", 0),
                        "content_type": mime_type,
                        "stored_path": None,
                    }
                )

            if "parts" in part:
                sub_body, sub_html, sub_attachments = self._parse_payload_parts(part)
                body_text += sub_body
                body_html += sub_html
                attachments.extend(sub_attachments)

        return body_text, body_html, attachments

    def _extract_email_address(self, raw_string):
        match = re.search(r"<([^>]+)>", raw_string)
        return match.group(1).strip() if match else raw_string.strip()

    def _parse_date(self, date_str):
        if not date_str:
            return timezone.now()
        try:
            return parsedate_to_datetime(date_str)
        except Exception:
            return timezone.now()
