import os
import requests
import msal
import logging
from datetime import datetime
from django.conf import settings
from django.utils import timezone

from leads.models import Lead
from communication.models import EmailLog
from authentication.models import User
from core.enums import DirectionChoice, CaseChoice, EmailStatusChoice

from communication.helpers import (
    extract_recipients,
    extract_bcc_from_headers,
    strip_quoted_text,
    html_to_text,
    process_attachments,
    extract_ip_and_location,
    resolve_geo,
    extract_company_name,
)

logger = logging.getLogger(__name__)


class MicrosoftGraphService:
    BASE_URL = "https://graph.microsoft.com/v1.0"
    TOKEN_FILE = "token_cache.json"

    def __init__(self):
        self.client_id = os.getenv("AZURE_CLIENT_ID")
        self.authority = "https://login.microsoftonline.com/consumers"
        self.scopes = ["User.Read", "Mail.Read"]

    # ------------------------------------------------------------------
    # AUTH
    # ------------------------------------------------------------------
    def get_access_token(self):
        """Authenticate via device flow and return access token"""
        import json

        cache = msal.SerializableTokenCache()
        if os.path.exists(self.TOKEN_FILE):
            try:
                with open(self.TOKEN_FILE, "r") as f:
                    cache.deserialize(f.read())
            except:
                pass

        app = msal.PublicClientApplication(
            self.client_id, authority=self.authority, token_cache=cache
        )

        result = None
        accounts = app.get_accounts()
        if accounts:
            result = app.acquire_token_silent(self.scopes, account=accounts[0])

        if not result:
            print("\n⚠️ AUTHENTICATION REQUIRED (One-Time) ⚠️")
            flow = app.initiate_device_flow(scopes=self.scopes)
            if "error" in flow:
                raise Exception(f"Azure Error: {flow.get('error_description')}")

            print(f"👉 Go to: {flow['verification_uri']}")
            print(f"👉 Code: {flow['user_code']}")
            
            result = app.acquire_token_by_device_flow(flow)
            
            if "access_token" in result:
                with open(self.TOKEN_FILE, "w") as f:
                    f.write(cache.serialize())

        return result["access_token"]

    # ------------------------------------------------------------------
    # FETCH EMAILS
    # ------------------------------------------------------------------
    def fetch_and_save_emails(self, folder='Inbox', max_pages=None):
        """Fetch emails from Microsoft Graph and save as EmailLog"""
        try:
            token = self.get_access_token()
        except Exception as e:
            logger.error("Auth Error: %s", e)
            return 0

        headers = {"Authorization": f"Bearer {token}"}
        select_fields = (
            "internetMessageHeaders,from,toRecipients,ccRecipients,bccRecipients,"
            "subject,body,receivedDateTime,sentDateTime,attachments,id"
        )

        if folder.lower() in ('sent', 'sentitems'):
            url = f"{self.BASE_URL}/me/mailFolders/SentItems/messages?$select={select_fields}&$expand=attachments&$top=50&orderby=sentDateTime desc"
            direction = DirectionChoice.OUTBOUND
        else:
            url = f"{self.BASE_URL}/me/messages?$select={select_fields}&$expand=attachments&$filter=isRead eq false&$top=50&orderby=receivedDateTime desc"
            direction = DirectionChoice.INBOUND

        saved_count = 0
        next_url = url
        page = 0
        while next_url:
            if max_pages is not None and page >= int(max_pages):
                break

            response = requests.get(next_url, headers=headers)
            if response.status_code != 200:
                logger.error("API Error: %s", response.text)
                break

            data = response.json()
            emails = data.get("value", [])
            for email_data in emails:
                if self.process_email(email_data, direction=direction):
                    saved_count += 1

            next_url = data.get('@odata.nextLink')
            page += 1

        logger.info("Saved %d emails from %s", saved_count, folder)
        return saved_count

    # ------------------------------------------------------------------
    # PROCESS SINGLE EMAIL
    # ------------------------------------------------------------------
    def process_email(self, email_data, direction=DirectionChoice.INBOUND):
        """Process Microsoft Graph email → EmailLog"""
        message_id = email_data["id"]

        if EmailLog.objects.filter(message_id=message_id).exists():
            return None

        sender_email = email_data["from"]["emailAddress"]["address"]
        sender_name = email_data["from"]["emailAddress"].get("name", "")
        subject = email_data.get("subject") or "(No Subject)"

        body_content = email_data.get("body", {})
        content = body_content.get("content") or ""
        content_type = (body_content.get("contentType") or "").lower()

        if content_type == "html":
            body_text = strip_quoted_text(html_to_text(content))
        else:
            body_text = strip_quoted_text(content)

        body_text = " ".join(body_text.split())[:5000]

        # Recipients
        to_recipients = extract_recipients(email_data.get("toRecipients"))
        cc_recipients = extract_recipients(email_data.get("ccRecipients"))
        bcc_recipients = extract_recipients(email_data.get("bccRecipients"))
        header_bcc = extract_bcc_from_headers(email_data.get("internetMessageHeaders"))
        combined_bcc = []
        for e in (header_bcc or []) + (bcc_recipients or []):
            if e and e not in combined_bcc:
                combined_bcc.append(e)
        bcc_recipients = combined_bcc

        timestamp = email_data.get("receivedDateTime") or email_data.get("sentDateTime")
        if timestamp:
            timestamp = datetime.fromisoformat(timestamp.replace('Z', '+00:00'))
        else:
            timestamp = timezone.now()

        attachments = process_attachments(email_data.get("attachments", []), message_id)

        ip_address, location = extract_ip_and_location(email_data.get("internetMessageHeaders", []))
        geo = resolve_geo(ip_address) if ip_address else None

        # Find or create Lead
        lead = self.find_or_create_lead(sender_email, sender_name, create=False)

        # Prepare DB fields
        email_log = EmailLog.objects.create(
            lead=lead,
            message_id=message_id,
            sender=sender_email,
            recipient=','.join(to_recipients) if to_recipients else "",
            cc=','.join(cc_recipients) if cc_recipients else "",
            bcc=','.join(bcc_recipients) if bcc_recipients else "",
            subject=subject,
            body_text=body_text,
            body_html=None,  # optional
            attachments=attachments,
            direction=direction,
            sent_at=timestamp,
            ip_address=ip_address,
            ip_country=geo.get('country') if geo else None,
            ip_region=geo.get('region') if geo else None,
            ip_city=geo.get('city') if geo else None,
            ip_postal_code=geo.get('postal') if geo else None,
            ip_latitude=geo.get('latitude') if geo else None,
            ip_longitude=geo.get('longitude') if geo else None,
            ip_timezone=geo.get('timezone') if geo else None,
            location=location or "",
            case_status=CaseChoice.RELEVANT if lead else CaseChoice.IRRELEVANT,
            email_status=EmailStatusChoice.UNREVIEWED,
            remark="",
        )

        logger.info("Saved email: %s | Lead: %s", subject[:50], getattr(lead, "company_name", "NoLead"))
        return email_log

    # ------------------------------------------------------------------
    # LEAD LOGIC
    # ------------------------------------------------------------------
    def find_or_create_lead(self, sender_email, sender_name, create=False):
        """Find existing lead. Optionally auto-create."""
        lead = Lead.objects.filter(email__iexact=sender_email).first()
        if lead:
            return lead

        domain = sender_email.split('@')[1] if '@' in sender_email else ''
        lead = Lead.objects.filter(company_name__icontains=domain.split('.')[0]).first()
        if lead:
            return lead

        if not create:
            return None

        default_owner = User.objects.filter(role__in=['recruiter', 'admin']).first() or User.objects.first()
        if not default_owner:
            return None

        company_name = extract_company_name(sender_email, sender_name)
        first_name = sender_name.split()[0] if sender_name else "Unknown"

        lead = Lead.objects.create(
            user=default_owner,
            company_name=company_name,
            first_name=first_name,
            last_name="Contact",
            email=sender_email,
            phone="",
            lead_source="Microsoft Graph Auto",
            status="new",
        )
        return lead
