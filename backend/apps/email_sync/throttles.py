from rest_framework.throttling import UserRateThrottle

from apps.email_sync.constants import BULK_EMAIL_PREVIEW_RATE, BULK_EMAIL_SEND_RATE


class BulkEmailSendThrottle(UserRateThrottle):
    scope = "bulk_email_send"

    def get_rate(self):
        return BULK_EMAIL_SEND_RATE


class BulkEmailPreviewThrottle(UserRateThrottle):
    scope = "bulk_email_preview"

    def get_rate(self):
        return BULK_EMAIL_PREVIEW_RATE
