from django.test import SimpleTestCase
from rest_framework.exceptions import PermissionDenied
from rest_framework import status

from apps.companies.messages import PERMISSION_DENIED_USER_MESSAGE
from core.exception_handler import custom_exception_handler


class PermissionDeniedEnvelopeTests(SimpleTestCase):
    def test_403_envelope_uses_standard_user_message(self):
        exc = PermissionDenied(detail="Permission Denied: Missing permission: candidate.read")
        response = custom_exception_handler(exc, context={})
        assert response is not None
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(response.data["error"]["code"], "PERMISSION_DENIED")
        self.assertEqual(response.data["error"]["message"], PERMISSION_DENIED_USER_MESSAGE)
