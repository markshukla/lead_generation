import base64
import logging

from django.conf import settings
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build

logger = logging.getLogger(__name__)

class GmailAPIClient:
    """A decoupled, memory-efficient client for fetching Gmail data."""

    def __init__(self, access_token, refresh_token, client_id, client_secret):
        creds = Credentials(
            token=access_token or None,
            refresh_token=refresh_token,
            token_uri="https://oauth2.googleapis.com/token",
            client_id=client_id,
            client_secret=client_secret
        )
        self.service = build('gmail', 'v1', credentials=creds, cache_discovery=False)

    def fetch_message_stream(self, label_ids=None, max_pages=None):
        """Yields full email payloads one by one to keep memory footprint low."""
        if label_ids is None:
            label_ids = ['INBOX']
            
        page = 0
        next_page_token = None

        while True:
            if max_pages is not None and page >= int(max_pages):
                break

            try:
                page_size = getattr(settings, "GMAIL_MESSAGE_PAGE_SIZE", 50)
                results = self.service.users().messages().list(
                    userId='me',
                    labelIds=label_ids,
                    maxResults=page_size,
                    pageToken=next_page_token
                ).execute()

                messages = results.get('messages', [])
                if not messages:
                    break

                for msg in messages:
                    full_msg = self.service.users().messages().get(
                        userId='me', id=msg['id'], format='full'
                    ).execute()
                    
                    yield full_msg

                next_page_token = results.get('nextPageToken')
                page += 1

                if not next_page_token:
                    break

            except Exception as e:
                logger.error(f"[GmailAPIClient] Error fetching page {page}: {e}")
                break

    def _decode_base64url(self, data):
        """Fixes missing padding on base64url strings returned by Google."""
        padded_data = data + "=" * ((4 - len(data) % 4) % 4)
        return base64.urlsafe_b64decode(padded_data)

    def fetch_attachment_bytes(self, message_id, attachment_id):
        """Fetches the raw bytes of a specific attachment."""
        try:
            att_data = self.service.users().messages().attachments().get(
                userId='me', messageId=message_id, id=attachment_id
            ).execute()
            return self._decode_base64url(att_data['data'])
        except Exception as e:
            logger.error(f"[GmailAPIClient] Failed to fetch attachment {attachment_id}: {e}")
            return None