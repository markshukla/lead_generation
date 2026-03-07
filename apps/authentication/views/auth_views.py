"""
Auth Views
==========
Handles:
  - Email/Phone + Password login (CustomTokenObtainPairView)
  - SSO login: Google, Facebook, LinkedIn (BaseLoginAPIView pattern)
  - Logout (session termination)
  - Token verify and refresh
"""

import logging

from django.utils import timezone
from rest_framework import generics, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenRefreshView, TokenVerifyView
from drf_spectacular.utils import extend_schema, extend_schema_view

from apps.authentication import api_descriptions, serializers, services
from apps.authentication.models import Session

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Email / Phone + Password Login
# ---------------------------------------------------------------------------

@extend_schema(**api_descriptions.CUSTOM_JWT_LOGIN_DESCRIPTION)
class CustomTokenObtainPairView(generics.CreateAPIView):
    """Email/Phone + password login. Returns access + refresh tokens + user data."""

    permission_classes = [AllowAny]
    serializer_class   = serializers.CustomTokenObtainPairSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(ser.validated_data, status=status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# SSO Base — plug-and-play: add a new provider by subclassing
# ---------------------------------------------------------------------------

class BaseLoginAPIView(generics.CreateAPIView):
    """
    Common SSO login flow:
      1. SSO token validated by serializer → ``validated_data["user"]`` populated
      2. JWT tokens issued by UserLoginService
      3. Response returned with tokens + user
    """

    permission_classes = [AllowAny]
    serializer_class   = None       # must be set by subclass

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)

        user = ser.validated_data["user"]
        data = services.UserLoginService(user).authenticate()
        data["message"] = "Logged in successfully."

        return Response(data, status=status.HTTP_200_OK)


@extend_schema(**api_descriptions.GOOGLE_LOGIN_DESCRIPTION)
class GoogleLoginAPIView(BaseLoginAPIView):
    serializer_class = serializers.GoogleLoginSerializer


@extend_schema(**api_descriptions.FACEBOOK_LOGIN_DESCRIPTION)
class FacebookLoginAPIView(BaseLoginAPIView):
    serializer_class = serializers.FacebookLoginSerializer


@extend_schema(**api_descriptions.LINKEDIN_LOGIN_DESCRIPTION)
class LinkedinLoginAPIView(BaseLoginAPIView):
    serializer_class = serializers.LinkedinLoginSerializer


# ---------------------------------------------------------------------------
# Logout
# ---------------------------------------------------------------------------

@extend_schema(**api_descriptions.CUSTOM_LOGOUT_DESCRIPTION)
class CustomLogoutView(generics.GenericAPIView):
    """
    Terminate all active sessions for the request user.

    Note: JWT tokens are not revoked unless blacklisting is enabled in SimpleJWT.
    """


    def post(self, request, *args, **kwargs):
        # 1. Terminate DB-backed Session
        Session.objects.filter(
            user=request.user,
            end_time__gte=timezone.now(),
        ).update(end_time=timezone.now())

        # 2. Blacklist the refresh token (disabling new access token generation)
        try:
            refresh_token = request.data.get("refresh")
            if refresh_token:
                token = RefreshToken(refresh_token)
                token.blacklist()
        except Exception as exc:
            logger.warning("Failed to blacklist refresh token on logout: %s", exc)

        # 3. Additionally blacklist the current Access token so the user is instantly cut off
        try:
            # We fetch the Access Token from the request authorization header 
            # and explicitly blacklist it
            auth_header = request.headers.get("Authorization", "")
            if auth_header.startswith("Bearer "):
                access_token = auth_header.split(" ")[1]
                from rest_framework_simplejwt.tokens import AccessToken
                # Need to convert AccessToken to a token object that can be blacklisted.
                # In SimpleJWT, OutstadingToken/Blacklist is generally tied to RefreshTokens, 
                # but we can force it or just rely on the session termination. Let's explicitly kill the token.
                from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken
                token_obj = AccessToken(access_token)
                
                # We need an outstanding token entry to blacklist it
                out_token, _ = OutstandingToken.objects.get_or_create(
                    jti=token_obj["jti"],
                    defaults={
                        "token": access_token,
                        "created_at": timezone.now(),
                        "expires_at": timezone.datetime.fromtimestamp(token_obj["exp"], tz=timezone.utc),
                        "user": request.user
                    }
                )
                BlacklistedToken.objects.get_or_create(token=out_token)
        except Exception as exc:
            logger.warning("Failed to blacklist access token on logout: %s", exc)

        return Response({"message": "Logged out successfully."}, status=status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# Token Utilities
# ---------------------------------------------------------------------------

@extend_schema(**api_descriptions.TOKEN_VERIFY_DESCRIPTION)
class CustomTokenVerifyView(TokenVerifyView):
    """Verify a JWT access token."""
    permission_classes = [AllowAny]


@extend_schema(**api_descriptions.TOKEN_REFRESH_DESCRIPTION)
class CustomTokenRefreshView(TokenRefreshView):
    """Refresh access token and extend active session end-time (best effort)."""

    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        response = super().post(request, *args, **kwargs)

        if response.status_code == 200:
            refresh_token = request.data.get("refresh")
            if refresh_token:
                try:
                    token   = RefreshToken(refresh_token)
                    user_id = token["user_id"]
                    services.extend_session_end_time(user_id)
                except Exception as exc:
                    logger.warning("Failed to extend session on token refresh: %s", exc)

        return response
