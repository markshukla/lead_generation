"""
Outlook API Client
==================
Handles MSAL Authentication and Graph API HTTP requests.
"""

import os
import logging
import msal
import requests
from django.conf import settings

logger = logging.getLogger(__name__)

class MicrosoftGraphClient:
    BASE_URL = "https://graph.microsoft.com/v1.0"
    TOKEN_FILE = "token_cache.json"

    def __init__(self):
        self.client_id = getattr(settings, "AZURE_CLIENT_ID", None)
        self.authority = getattr(settings, "AZURE_AUTHORITY", "https://login.microsoftonline.com/consumers")
        
        if not self.client_id:
            logger.warning("AZURE_CLIENT_ID is not set in Django settings.")

        self.scopes = [
            "User.Read",
            "Mail.ReadWrite",
            "Mail.Send",
            "Calendars.Read",
            "Calendars.ReadWrite",
        ]

    def get_token_cache(self):
        cache = msal.SerializableTokenCache()
        if os.path.exists(self.TOKEN_FILE):
            try:
                with open(self.TOKEN_FILE, "r") as f:
                    cache.deserialize(f.read())
            except Exception as e:
                logger.warning(f"Failed to read token cache: {e}")
        return cache

    def save_token_cache(self, cache):
        try:
            if cache.has_state_changed:
                with open(self.TOKEN_FILE, "w") as f:
                    f.write(cache.serialize())
                logger.debug("Token cache saved successfully.")
        except Exception as e:
            logger.error(f"Failed to save token cache: {e}")

    def get_access_token(self):
        cache = self.get_token_cache()
        app = msal.PublicClientApplication(
            self.client_id,
            authority=self.authority,
            token_cache=cache
        )

        accounts = app.get_accounts()
        result = app.acquire_token_silent(self.scopes, account=accounts[0]) if accounts else None

        if not result:
            raise Exception("Auth Required: Token not found or expired. Please re-authenticate manually.")

        self.save_token_cache(cache)
        return result["access_token"]

    def fetch_message_stream(self, folder="Inbox", max_pages=None):
        try:
            token = self.get_access_token()
        except Exception as e:
            logger.error(f"Authentication failed: {e}")
            return []

        headers = {"Authorization": f"Bearer {token}"}
        select_fields = (
            "internetMessageHeaders,from,toRecipients,ccRecipients,bccRecipients,"
            "subject,body,receivedDateTime,sentDateTime,attachments,id,hasAttachments"
        )
        base_query = f"?$select={select_fields}&$expand=attachments&$top=50&$orderby=receivedDateTime desc"
        url = f"{self.BASE_URL}/me/messages{base_query}"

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
                
                for email in emails:
                    yield email, headers
                
                next_url = payload.get("@odata.nextLink")
                page += 1
                
            except requests.RequestException as e:
                logger.error(f"Network error fetching emails: {e}")
                break

    def fetch_attachment_bytes(self, message_id, headers):
        url = f"{self.BASE_URL}/me/messages/{message_id}/attachments"
        try:
            resp = requests.get(url, headers=headers, timeout=15)
            if resp.status_code != 200:
                logger.error(f"Attachment fetch failed for msg {message_id}: {resp.text}")
                return []
            return resp.json().get("value", [])
        except requests.RequestException as e:
            logger.error(f"Network error fetching attachments: {e}")
            return []
