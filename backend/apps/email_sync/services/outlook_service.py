"""
Outlook Email Service
=====================
Implements BaseEmailService to fetch and parse emails from Microsoft Graph API.
"""

import logging
import base64
import os
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from django.utils import timezone

from apps.leads import selectors as lead_selectors
from apps.email_sync.services.base_service import BaseEmailService
from apps.email_sync.providers.outlook_client import MicrosoftGraphClient
from apps.email_sync.services.attachment_service import AttachmentParserService
from core.enums import DirectionChoice, EmailProviderChoice
from core.s3_helper import upload_attachment_to_s3, mark_attachment_uploaded, ALLOWED_ATTACHMENT_TYPES
from apps.email_sync.utils import (
    extract_all_recipients,
    get_email_body_text,
    has_attachments,
    extract_ip_and_location,
    safe_ip,
    resolve_geo,
)

logger = logging.getLogger(__name__)

class OutlookService(BaseEmailService):
    provider_name = EmailProviderChoice.OUTLOOK

    def __init__(self, user, direction=DirectionChoice.INBOUND):
        self.user = user
        self.direction = direction
        self.client = MicrosoftGraphClient()
        self.current_auth_headers = None

    def fetch_emails(self, folder="Inbox", max_pages=None) -> List[Dict[str, Any]]:
        """Yields raw email payloads from Outlook via MS Graph."""
        for payload, headers in self.client.fetch_message_stream(folder=folder, max_pages=max_pages):
            self.current_auth_headers = headers
            yield payload

    def parse_payload(self, raw_payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        message_id = raw_payload.get("id")
        if not message_id:
            return None

        sender_data = raw_payload.get("from", {}).get("emailAddress", {}) or {}
        sender_email = sender_data.get("address") or ""
        if not sender_email:
            return None

        to_list, cc_list, header_bcc_list = extract_all_recipients(raw_payload)
        body_text = get_email_body_text(raw_payload, max_length=50000)

        attachments_meta = [
            {
                "id": att.get("id"), 
                "name": att.get("name"), 
                "size": att.get("size"), 
                "content_type": att.get("contentType"), 
                "stored_path": None
            } 
            for att in raw_payload.get("attachments", [])
        ]

        timestamp_str = raw_payload.get("receivedDateTime") or raw_payload.get("sentDateTime")
        sent_at = timezone.now()
        if timestamp_str:
            try:
                sent_at = datetime.fromisoformat(timestamp_str.replace("Z", "+00:00"))
            except ValueError:
                pass

        headers_list = raw_payload.get("internetMessageHeaders", []) or []
        raw_ip, location = extract_ip_and_location(headers_list)
        ip_addr = safe_ip(raw_ip)
        geo = resolve_geo(ip_addr) if ip_addr else None

        lead = lead_selectors.get_lead_by_email(email=sender_email)

        return {
            "user": self.user,
            "lead": lead,
            "message_id": message_id,
            "direction": self.direction,
            "sender": sender_email,
            "recipient": ",".join(to_list),
            "cc": ",".join(cc_list),
            "bcc": ",".join(header_bcc_list),
            "subject": raw_payload.get("subject") or "(No Subject)",
            "body_text": body_text,
            "attachments": attachments_meta,
            "sent_at": sent_at,
            "ip_address": ip_addr,
            "location": location or "",
            "ip_country": geo.get("country") if geo else None,
            "ip_region": geo.get("region") if geo else None,
            "ip_city": geo.get("city") if geo else None,
            "ip_postal_code": geo.get("postal") if geo else None,
            "ip_latitude": geo.get("latitude") if geo else None,
            "ip_longitude": geo.get("longitude") if geo else None,
            "ip_timezone": geo.get("timezone") if geo else None,
            "_raw_has_attachments": raw_payload.get("hasAttachments", False)
        }

    def process_email(self, parsed_data: Dict[str, Any]) -> tuple[Any, bool]:
        has_atts = parsed_data.pop("_raw_has_attachments", False)

        email_log, created = super().process_email(parsed_data)
        if email_log and (has_atts or isinstance(email_log.attachments, list) and email_log.attachments):
            if self.current_auth_headers:
                self._process_attachments(email_log, email_log.message_id, self.current_auth_headers)
        return email_log, created

    def _process_attachments(self, email_log, message_id, headers):
        attachments_data = self.client.fetch_attachment_bytes(message_id, headers)
        for att in attachments_data:
            att_id = att.get("id")
            name = att.get("name") or "unnamed"
            content_bytes = att.get("contentBytes")
            
            if not content_bytes:
                continue

            ext = os.path.splitext(name)[1].lower()
            if ext not in ALLOWED_ATTACHMENT_TYPES:
                continue

            try:
                file_bytes = base64.b64decode(content_bytes)

                s3_url = upload_attachment_to_s3(file_bytes, name)
                
                if s3_url:
                    mark_attachment_uploaded(email_log, att_id, s3_url)

                if ext in {".csv", ".xlsx", ".xls"}:
                    try:
                        AttachmentParserService.process_linkedin_attachment(email_log, file_bytes, name)
                    except Exception as e:
                        logger.exception(f"[OutlookService] LinkedIn Parse failed for {name}: {e}")

            except Exception as e:
                logger.exception(f"[OutlookService] Failed to process attachment {name}: {e}")
