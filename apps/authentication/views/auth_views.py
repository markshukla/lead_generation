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
from rest_framework.response import Response
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenRefreshView, TokenVerifyView
from drf_spectacular.utils import extend_schema

from apps.authentication import api_descriptions, serializers, services
from apps.authentication.models import Session
from core.mixins import PublicAPIMixin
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
        return Response(
            {"success": True, "data": ser.validated_data},
            status=status.HTTP_200_OK,
        )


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

    throttle_classes   = [AuthRateThrottle]
    serializer_class   = None       # must be set by subclass

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)

        user = ser.validated_data["user"]
        data = services.UserLoginService(user).authenticate()
        data["message"] = "Logged in successfully."

        return Response({"success": True, "data": data}, status=status.HTTP_200_OK)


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
    Logout: terminate DB sessions and blacklist the refresh token.

    The access token cannot be revoked (SimpleJWT only blacklists refresh
    tokens). It will expire naturally after ACCESS_TOKEN_LIFETIME.
    """

    throttle_classes   = [AuthRateThrottle]
    serializer_class   = serializers.LogoutSerializer

    def post(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)

        # 1. Terminate all active DB sessions for this user
        Session.objects.filter(
            user=request.user,
            end_time__gte=timezone.now(),
        ).update(end_time=timezone.now())

        # 2. Blacklist the refresh token (prevents new access tokens)
        try:
            token = RefreshToken(ser.validated_data["refresh"])
            token.blacklist()
        except Exception as exc:
            logger.warning("Failed to blacklist refresh token on logout: %s", exc)
            return Response(
                {"success": False, "error": {"code": "TOKEN_ERROR", "message": "Invalid or expired refresh token."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(
            {"success": True, "data": {"message": "Logged out successfully."}},
            status=status.HTTP_200_OK,
        )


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
