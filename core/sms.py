from django.conf import settings
import requests


# def send_sms_func(phone_number, body):
#     payload = {
#         "variables_values": str(body),
#         "route": "otp",
#         "numbers": phone_number,
#     }

#     headers = {
#         "authorization": settings.FAST2SMS_API_KEY,
#         "Content-Type": "application/json",
#     }

#     response = requests.post(settings.FAST2SMS_URL, json=payload, headers=headers)
#     # return response


def send_sms_func(phone_number, body):
    """Send OTP with a custom message using 2Factor API"""
    url = f"{settings.TWO_FACTOR_URL}/{settings.TWO_FACTOR_API_KEY}/SMS/{phone_number}/{body}"

    try:
        response = requests.get(url, timeout=10)
        response_data = response.json()

        if response.status_code == 200 and response_data.get("Status") == "Success":
            return True
        else:
            # Log error
            print(f"SMS sending failed: {response_data}")
            return False
    except requests.RequestException as e:
        print(f"SMS sending error: {e}")
        return False
