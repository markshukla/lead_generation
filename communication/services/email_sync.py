import logging
import base64
import requests
import msal
import os
from datetime import datetime
from django.conf import settings 
from django.utils import timezone

from leads.models import Lead
from communication.models import EmailLog
from core.enums import DirectionChoice, EmailStatusChoice
from communication.utils import (
    extract_all_recipients,
    get_email_body_text,
    has_attachments,
    extract_ip_and_location,
    safe_ip,
    resolve_geo,
)
from .attachment import AttachmentParserService
from core.s3_helper import upload_attachment_to_s3, mark_attachment_uploaded, ALLOWED_ATTACHMENT_TYPES

logger = logging.getLogger(__name__)

class MicrosoftGraphService:
    BASE_URL = "https://graph.microsoft.com/v1.0"
    TOKEN_FILE = "token_cache.json"

    def __init__(self):
        # Read from Django settings
        self.client_id = getattr(settings, "AZURE_CLIENT_ID", None)
        self.authority = getattr(settings, "AZURE_AUTHORITY", "https://login.microsoftonline.com/consumers")
        
        if not self.client_id:
            raise ValueError("AZURE_CLIENT_ID is not set in Django settings.")

        self.scopes = [
            "User.Read",
            "Mail.ReadWrite",
            "Mail.Send",
            "Calendars.Read",
            "Calendars.ReadWrite",
        ]

    def get_token_cache(self):
        """Load or create MSAL SerializableTokenCache"""
        cache = msal.SerializableTokenCache()
        if os.path.exists(self.TOKEN_FILE):
            try:
                with open(self.TOKEN_FILE, "r") as f:
                    cache.deserialize(f.read())
            except Exception as e:
                logger.warning(f"Failed to read token cache: {e}")
        return cache

    def save_token_cache(self, cache):
        """Save MSAL token cache to disk to persist Refresh Token chain"""
        try:
            if cache.has_state_changed:
                with open(self.TOKEN_FILE, "w") as f:
                    f.write(cache.serialize())
                logger.debug("Token cache saved successfully.")
        except Exception as e:
            logger.error(f"Failed to save token cache: {e}")

    def get_access_token(self):
        """
        Get valid access token using MSAL with Refresh Token support.
        Ensures token cache is persisted to support 90-day refresh.
        """
        cache = self.get_token_cache()
        app = msal.PublicClientApplication(
            self.client_id,
            authority=self.authority,
            token_cache=cache
        )

        accounts = app.get_accounts()
        result = app.acquire_token_silent(self.scopes, account=accounts[0]) if accounts else None

        if not result:
            # Token expired or file missing - Manual re-auth required
            raise Exception("Auth Required: Token not found or expired. Please re-authenticate manually.")

        # Always save updated cache after MSAL refresh to persist new refresh tokens
        self.save_token_cache(cache)
        return result["access_token"]

    def fetch_and_save_emails(self, folder="Inbox", max_pages=None):
        try:
            token = self.get_access_token()
        except Exception as e:
            logger.error(f"Authentication failed: {e}")
            return 0

        headers = {"Authorization": f"Bearer {token}"}
        
        select_fields = (
            "internetMessageHeaders,from,toRecipients,ccRecipients,bccRecipients,"
            "subject,body,receivedDateTime,sentDateTime,attachments,id,hasAttachments"
        )
        
        base_query = f"?$select={select_fields}&$expand=attachments&$top=50&$orderby=receivedDateTime desc"
        
        if folder.lower() in ["sent", "sentitems"]:
            url = f"{self.BASE_URL}/me/messages{base_query}" # You can refine for SentItems if needed
            direction = DirectionChoice.OUTBOUND
        else:
            url = f"{self.BASE_URL}/me/messages{base_query}"
            direction = DirectionChoice.INBOUND

        saved_count = 0
        next_url = url
        page = 0

        while next_url:
            if max_pages is not None and page >= int(max_pages):
                break

            try:
                resp = requests.get(next_url, headers=headers, timeout=15)
                if resp.status_code != 200:
                    logger.error(f"Graph API error {resp.status_code}: {resp.text}")
                    break
                
                payload = resp.json()
                emails = payload.get("value", [])
                
                for email_data in emails:
                    if self.process_email(email_data, direction, headers):
                        saved_count += 1
                
                next_url = payload.get("@odata.nextLink")
                page += 1
                
            except requests.RequestException as e:
                logger.error(f"Network error fetching emails: {e}")
                break

        return saved_count

    def process_email(self, email_data, direction, auth_headers):
        message_id = email_data.get("id")
        if not message_id:
            return None
            
        if EmailLog.objects.filter(message_id=message_id).exists():
            return None

        # Parse sender
        sender_data = email_data.get("from", {}).get("emailAddress", {}) or {}
        sender_email = sender_data.get("address") or ""
        if not sender_email:
            return None

        # Parse recipients & body
        to_list, cc_list, header_bcc_list = extract_all_recipients(email_data)
        body_text = get_email_body_text(email_data, max_length=5000)

        # Attachments Meta (Initially stored_path is None)
        attachments_meta = [
            {
                "id": att.get("id"), 
                "name": att.get("name"), 
                "size": att.get("size"), 
                "content_type": att.get("contentType"), 
                "stored_path": None
            } 
            for att in email_data.get("attachments", [])
        ]

        # Timestamp
        timestamp_str = email_data.get("receivedDateTime") or email_data.get("sentDateTime")
        sent_at = timezone.now()
        if timestamp_str:
            try:
                sent_at = datetime.fromisoformat(timestamp_str.replace("Z", "+00:00"))
            except ValueError:
                pass

        # IP & Geo
        headers_list = email_data.get("internetMessageHeaders", []) or []
        raw_ip, location = extract_ip_and_location(headers_list)
        ip_addr = safe_ip(raw_ip)
        geo = resolve_geo(ip_addr) if ip_addr else None

        # Link Lead
        lead = Lead.objects.filter(email__iexact=sender_email).first()

        # Create Log
        email_log = EmailLog.objects.create(
            lead=lead,
            message_id=message_id,
            direction=direction,
            sender=sender_email,
            recipient=",".join(to_list),
            cc=",".join(cc_list),
            bcc=",".join(header_bcc_list),
            subject=email_data.get("subject") or "(No Subject)",
            body_text=body_text,
            attachments=attachments_meta,
            email_status=EmailStatusChoice.UNREVIEWED,
            sent_at=sent_at,
            ip_address=ip_addr,
            location=location or "",
            ip_country=geo.get("country") if geo else None,
            ip_region=geo.get("region") if geo else None,
            ip_city=geo.get("city") if geo else None,
            ip_postal_code=geo.get("postal") if geo else None,
            ip_latitude=geo.get("latitude") if geo else None,
            ip_longitude=geo.get("longitude") if geo else None,
            ip_timezone=geo.get("timezone") if geo else None,
        )

        # Process attachments if present
        if email_data.get("hasAttachments", False) or has_attachments(email_data.get("attachments")):
            self.process_attachments_s3(email_log, message_id, auth_headers)

        return email_log

    def process_attachments_s3(self, email_log, message_id, headers):
        """
        Fetch attachments, upload allowed types to S3, and parse LinkedIn data if applicable.
        """
        url = f"{self.BASE_URL}/me/messages/{message_id}/attachments"
        try:
            resp = requests.get(url, headers=headers, timeout=15)
            if resp.status_code != 200:
                logger.error(f"Attachment fetch failed for msg {message_id}: {resp.text}")
                return
            
            attachments_data = resp.json().get("value", [])
        except requests.RequestException as e:
            logger.error(f"Network error fetching attachments: {e}")
            return

        for att in attachments_data:
            att_id = att.get("id")
            name = att.get("name") or "unnamed"
            content_bytes = att.get("contentBytes")
            
            if not content_bytes:
                continue

            # Check Extension
            ext = os.path.splitext(name)[1].lower()
            if ext not in ALLOWED_ATTACHMENT_TYPES:
                logger.info(f"Skipping attachment {name}: type {ext} not allowed.")
                continue

            try:
                file_bytes = base64.b64decode(content_bytes)

                # 1. Upload to S3
                s3_url = upload_attachment_to_s3(file_bytes, name)
                
                if s3_url:
                    mark_attachment_uploaded(email_log, att_id, s3_url)
                    logger.info(f"Uploaded attachment {name} -> {s3_url}")

                # 2. Parse LinkedIn Data (only for spreadsheets)
                if ext in {".csv", ".xlsx", ".xls"}:
                    try:
                        logger.info(f"Parsing LinkedIn data from {name}...")
                        AttachmentParserService.process_linkedin_attachment(email_log, file_bytes, name)
                    except Exception as e:
                        logger.exception(f"LinkedIn Parse failed for {name}: {e}")

            except Exception as e:
                logger.exception(f"Failed to process attachment {name}: {e}")
