from types import SimpleNamespace
from unittest.mock import patch

from django.test import override_settings
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.email_sync.views.gmail_connect_views import GmailConnectAPIView


@override_settings(
    GOOGLE_CLIENT_ID_WEB="client-id",
    GOOGLE_CLIENT_SECRET="client-secret",
)
@patch("apps.email_sync.views.gmail_connect_views.Flow.from_client_config")
def test_gmail_connect_masks_internal_errors(mock_flow_factory):
    mock_flow_factory.side_effect = RuntimeError("client_secret missing from Google config")

    request = APIRequestFactory().get("/emails/gmail/connect/", HTTP_HOST="localhost:8000")
    force_authenticate(request, user=SimpleNamespace(is_authenticated=True, id=123, pk=123))

    response = GmailConnectAPIView.as_view()(request)

    assert response.status_code == 500
    assert response.data["error"]["code"] == "SERVER_ERROR"
    assert (
        response.data["error"]["message"]
        == "We could not start Gmail connect right now. Please try again later."
    )
