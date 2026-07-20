from django.test import SimpleTestCase

from apps.email_sync.choices import BulkEmailErrorCode
from apps.email_sync.providers.outlook_auth import OutlookAuthenticationError
from apps.email_sync.providers.outlook_client import OutlookGraphAPIError
from apps.email_sync.services.bulk_email_error_service import (
    classify_exception,
    error_code_for_skip_reason,
    user_message_for_code,
)


class BulkEmailErrorServiceTests(SimpleTestCase):
    def test_graph_auth_error_maps_to_user_message(self):
        code, message = classify_exception(OutlookAuthenticationError("token expired"))
        self.assertEqual(code, BulkEmailErrorCode.GRAPH_AUTH_FAILED)
        self.assertEqual(message, user_message_for_code(BulkEmailErrorCode.GRAPH_AUTH_FAILED))
        self.assertNotIn("token", message.lower())

    def test_graph_429_maps_to_rate_limited(self):
        code, message = classify_exception(OutlookGraphAPIError("Microsoft Graph API error 429: throttled"))
        self.assertEqual(code, BulkEmailErrorCode.RATE_LIMITED)
        self.assertNotIn("429", message)

    def test_merge_attribute_error_maps_to_merge_error(self):
        code, message = classify_exception(AttributeError("'PhoneNumber' object has no attribute 'strip'"))
        self.assertEqual(code, BulkEmailErrorCode.MERGE_ERROR)
        self.assertNotIn("PhoneNumber", message)

    def test_skip_reason_maps_to_error_code(self):
        self.assertEqual(error_code_for_skip_reason("MISSING_EMAIL"), BulkEmailErrorCode.MISSING_EMAIL)
