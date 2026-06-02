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
        try:
            client = MicrosoftGraphClient()
            content = f"<h3>{title}</h3><div style='margin-top:5px'>{message}</div>"
            if link_url:
                content += f"<br><div style='margin-top:10px'><a href='{link_url}'>View Details</a></div>"

            payload = {
                "body": {
                    "contentType": "html",
                    "content": content,
                }
            }
            return client.post_json(f"chats/{chat_id}/messages", payload, expected_status=201)

        except Exception as exc:
            logger.error("Teams connection failed: %s", exc)
            return False

    @classmethod
    def dispatch_lead_alert(cls, lead):
        channels = email_selectors.get_active_teams_channels().filter(notify_on_new_lead=True)

        if not channels.exists():
            logger.info("Skipping Teams alert: No active channels configured.")
            return

        title = "New Lead Created"
        message = f"""
        <b>Name:</b> {lead.first_name}<br>
        <b>Company:</b> {lead.company_name or 'N/A'}<br>
        <b>Email:</b> {lead.email}
        """
        link = (
            f"{settings.SITE_URL}/admin/leads/lead/{lead.id}/change/"
            if hasattr(settings, "SITE_URL")
            else None
        )

        count = 0
        for channel in channels:
            if cls._send_to_chat(channel.chat_id, title, message, link):
                count += 1

        logger.info("Sent Teams alert to %s channels.", count)
