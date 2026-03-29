import logging

from django.conf import settings
import requests

logger = logging.getLogger(__name__)


def send_sms_func(phone_number, body):
    """Send OTP with a custom message using 2Factor API."""
    url = f"{settings.TWO_FACTOR_URL}/{settings.TWO_FACTOR_API_KEY}/SMS/{phone_number}/{body}"

    try:
        response = requests.get(url, timeout=10)
        response_data = response.json()

        if response.status_code == 200 and response_data.get("Status") == "Success":
            return True

        logger.warning("SMS sending failed for %s: %s", phone_number, response_data)
        return False
    except requests.RequestException:
        logger.exception("SMS sending error for %s", phone_number)
        return False
