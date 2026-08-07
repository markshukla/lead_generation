"""
Gmail OAuth Connect Views
=========================
Allows authenticated users to connect their Gmail account for sync.
Flow: GET /connect/ → get auth_url → user visits → callback saves tokens.
"""

import logging
from urllib.parse import quote

from django.conf import settings
from django.core.signing import Signer, BadSignature
from django.shortcuts import redirect
from rest_framework import status
from rest_framework.views import APIView
from rest_framework.response import Response
from google_auth_oauthlib.flow import Flow

from apps.authentication import selectors as auth_selectors

logger = logging.getLogger(__name__)

from apps.email_sync.constants import GMAIL_OAUTH_SCOPES


def _get_redirect_uri(request) -> str:
    """Build the OAuth callback URL (must match Google Cloud Console)."""
    base = request.build_absolute_uri("/").rstrip("/")
    return f"{base}/emails/gmail/callback/"


class GmailConnectAPIView(APIView):
    """
    Returns the Google OAuth URL for the user to authorize Gmail access.
    User must be authenticated. After authorizing, they are redirected to callback.
    """

    def get(self, request):
        if not request.user.is_authenticated:
            return Response(
                {"success": False, "error": {"code": "AUTH_REQUIRED", "message": "Authentication required."}},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        client_id = getattr(settings, "GOOGLE_CLIENT_ID_WEB", None) or getattr(settings, "GOOGLE_CLIENT_ID", None)
        client_secret = getattr(settings, "GOOGLE_CLIENT_SECRET", "") or ""

        if not client_id or not client_secret:
            return Response(
                {
                    "success": False,
                    "error": {
                        "code": "CONFIG_ERROR",
                        "message": "Gmail connect is not configured. Set GOOGLE_CLIENT_ID_WEB and GOOGLE_CLIENT_SECRET in .env",
                    },
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        try:
            # Generate a signed state for security
            state = Signer().sign(str(request.user.id))

            flow = Flow.from_client_config(
                {
                    "web": {
                        "client_id": client_id,
                        "client_secret": client_secret,
                        "auth_uri": "https://accounts.google.com/o/oauth2/v2/auth",
                        "token_uri": "https://oauth2.googleapis.com/token",
                        "redirect_uris": [_get_redirect_uri(request)],
                    }
                },
                scopes=GMAIL_OAUTH_SCOPES,
                redirect_uri=_get_redirect_uri(request),
            )

            # Pass state directly to authorization_url
            auth_url, _ = flow.authorization_url(
                access_type="offline",
                include_granted_scopes="true",
                prompt="consent",
                state=state,
            )

            return Response({"success": True, "data": {"auth_url": auth_url}})
        except Exception as exc:
            logger.exception("Gmail connect URL generation failed: %s", exc)
            return Response(
                {
                    "success": False,
                    "error": {
                        "code": "SERVER_ERROR",
                        "message": "We could not start Gmail connect right now. Please try again later.",
                    },
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )


class GmailCallbackView(APIView):
    """
    OAuth callback — Google redirects here with ?code=...&state=...
    Exchanges code for tokens, saves to user, redirects to frontend.
    Public (no JWT) because it's a browser redirect from Google.
    """

    permission_classes = []
    authentication_classes = []

    def get(self, request):
        code = request.GET.get("code")
        state = request.GET.get("state")

        if not code or not state:
            return self._redirect_error("Missing code or state from Google.")

        try:
            user_id = Signer().unsign(state)
        except BadSignature:
            return self._redirect_error("Invalid state. Please try connecting again.")

        try:
            user_pk = int(user_id)
        except ValueError:
            return self._redirect_error("User not found.")
        user = auth_selectors.get_user_by_id(user_id=user_pk)
        if user is None:
            return self._redirect_error("User not found.")

        client_id = getattr(settings, "GOOGLE_CLIENT_ID_WEB", None) or getattr(settings, "GOOGLE_CLIENT_ID", None)
        client_secret = getattr(settings, "GOOGLE_CLIENT_SECRET", "") or ""

        if not client_id or not client_secret:
            return self._redirect_error("Gmail connect is not configured.")

        try:
            flow = Flow.from_client_config(
                {
                    "web": {
                        "client_id": client_id,
                        "client_secret": client_secret,
                        "auth_uri": "https://accounts.google.com/o/oauth2/v2/auth",
                        "token_uri": "https://oauth2.googleapis.com/token",
                        "redirect_uris": [_get_redirect_uri(request)],
                    }
                },
                scopes=GMAIL_OAUTH_SCOPES,
                redirect_uri=_get_redirect_uri(request),
            )

            # Exchange code for credentials
            flow.fetch_token(code=code)
            credentials = flow.credentials

            # Save tokens to user model
            user.gmail_access_token = credentials.token
            user.gmail_refresh_token = credentials.refresh_token
            user.save(update_fields=["gmail_access_token", "gmail_refresh_token"])

            logger.info("User %s connected Gmail successfully.", user.id)
            return self._redirect_success()
        except Exception as exc:
            logger.exception("Gmail token exchange failed: %s", exc)
            return self._redirect_error("Failed to get Gmail access. Please try again.")

    def _redirect_error(self, message: str):
        frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:3000")
        return redirect(f"{frontend_url}/dashboard?gmail_connect=error&message={quote(message)}")

    def _redirect_success(self):
        frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:3000")
        return redirect(f"{frontend_url}/dashboard?gmail_connect=success")