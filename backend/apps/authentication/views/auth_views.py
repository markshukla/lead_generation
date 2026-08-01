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

from rest_framework import generics, status
from rest_framework.response import Response
from rest_framework_simplejwt.views import TokenRefreshView, TokenVerifyView
from rest_framework_simplejwt.tokens import RefreshToken
from drf_spectacular.utils import extend_schema

from apps.authentication import api_descriptions, serializers, services
from core.mixins import PublicAPIMixin, SuccessResponseEnvelopeMixin
from core.throttles import AuthRateThrottle

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Email / Phone + Password Login
# ---------------------------------------------------------------------------

@extend_schema(**api_descriptions.CUSTOM_JWT_LOGIN_DESCRIPTION)
class CustomTokenObtainPairView(PublicAPIMixin, generics.CreateAPIView):
    """Email/Phone + password login. Returns access + refresh tokens + user data."""

    throttle_classes   = [AuthRateThrottle]
    serializer_class   = serializers.CustomTokenObtainPairSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(ser.validated_data, status=status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# SSO Base — plug-and-play: add a new provider by subclassing
# ---------------------------------------------------------------------------

class BaseLoginAPIView(PublicAPIMixin, generics.CreateAPIView):
    """
    Common SSO login flow:
      1. SSO token validated by serializer → ``validated_data["user"]`` populated
      2. JWT tokens issued by UserLoginService
      3. Response returned with tokens + user
    """

    throttle_classes   = []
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
class CustomLogoutView(SuccessResponseEnvelopeMixin, generics.GenericAPIView):
    """
    Logout: terminate DB sessions and blacklist the refresh token.

    The access token cannot be revoked (SimpleJWT only blacklists refresh
    tokens). It will expire naturally after ACCESS_TOKEN_LIFETIME.
    """

    throttle_classes   = [AuthRateThrottle]
    serializer_class   = serializers.LogoutSerializer

    def post(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = services.logout_user(
            user=request.user,
            refresh=ser.validated_data.get("refresh"),
        )
        return Response(data, status=status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# Token Utilities
# ---------------------------------------------------------------------------

@extend_schema(**api_descriptions.TOKEN_VERIFY_DESCRIPTION)
class CustomTokenVerifyView(PublicAPIMixin, TokenVerifyView):
    """Verify a JWT access token."""
    throttle_classes = [AuthRateThrottle]


@extend_schema(**api_descriptions.TOKEN_REFRESH_DESCRIPTION)
class CustomTokenRefreshView(PublicAPIMixin, TokenRefreshView):
    """Refresh access token and extend active session end-time (best effort)."""

    throttle_classes = [AuthRateThrottle]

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
