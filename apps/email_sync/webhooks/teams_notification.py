import requests
import logging
from django.conf import settings

from apps.email_sync import selectors as email_selectors
from apps.email_sync.providers.outlook_client import MicrosoftGraphClient


logger = logging.getLogger(__name__)

class TeamsNotificationService:
    """
    Enterprise Service for dispatching Teams notifications.
    Designed to be synchronous now, but easily moved to Celery later.
    """

    @staticmethod
    def _send_to_chat(chat_id, title, message, link_url=None):
        """Internal method to send the actual API request."""
        try:
            service = MicrosoftGraphClient()
            token = service.get_access_token()
            
            url = f"https://graph.microsoft.com/v1.0/chats/{chat_id}/messages"
            
            content = f"<h3>{title}</h3><div style='margin-top:5px'>{message}</div>"
            if link_url:
                content += f"<br><div style='margin-top:10px'><a href='{link_url}'>View Details</a></div>"

            payload = {
                "body": {
                    "contentType": "html",
                    "content": content
                }
            }
            
            resp = requests.post(
                url, 
                json=payload, 
                headers={"Authorization": f"Bearer {token}"},
                timeout=5  # IMPORTANT: Timeout so your admin doesn't hang forever
            )
            
            if resp.status_code == 201:
                return True
            else:
                logger.error(f"Teams API Error ({resp.status_code}): {resp.text}")
                return False

        except Exception as e:
            logger.error(f"Teams Connection Failed: {str(e)}")
            return False

    @classmethod
    def dispatch_lead_alert(cls, lead):
        """
        Public method to notify about a new Lead.
        Finds ALL active channels configured for 'New Lead' alerts.
        """
        # 1. Fetch Config from DB
        channels = email_selectors.get_active_teams_channels().filter(
            notify_on_new_lead=True
        )
        
        if not channels.exists():
            logger.info("Skipping Teams alert: No active channels configured.")
            return

        # 2. Build Message Content
        title = "🚀 New Lead Created"
        message = f"""
        <b>Name:</b> {lead.first_name}<br>
        <b>Company:</b> {lead.company_name or 'N/A'}<br>
        <b>Email:</b> {lead.email}
        """
        # Dynamic Link to Admin
        link = f"{settings.SITE_URL}/admin/leads/lead/{lead.id}/change/" if hasattr(settings, 'SITE_URL') else None

        # 3. Loop and Send (Safely)
        count = 0
        for channel in channels:
            success = cls._send_to_chat(channel.chat_id, title, message, link)
            if success:
                count += 1
        
        logger.info(f"Sent Teams alert to {count} channels.")
