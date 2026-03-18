"""
Auth Serializers
================
Covers:
  - Email/Phone + Password login (CustomTokenObtainPairSerializer)
  - SSO base + Google / Facebook / LinkedIn concrete implementations
"""

import requests as http_requests

from django.conf import settings
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from google.oauth2 import id_token as google_id_token
from google.auth.transport import requests as google_requests

from apps.authentication import services
from apps.authentication.models import User
from apps.authentication.helpers import validate_email_or_phone_exist
from core.validations import CustomValidationError


# ---------------------------------------------------------------------------
# Email / Phone + Password Login
# ---------------------------------------------------------------------------

class CustomTokenObtainPairSerializer(serializers.Serializer):
    """
    Authenticate with email OR phone + password.

    Returns SimpleJWT refresh/access tokens plus a compact user payload.
    All device/session metadata fields are optional.
    """

    # --- Session metadata (optional) ---
    browserInfo = serializers.CharField(required=False, write_only=True)
    ipAddress   = serializers.CharField(required=False, write_only=True)
    osInfo      = serializers.CharField(required=False, write_only=True)
    timezone    = serializers.CharField(required=False, write_only=True)
    location    = serializers.JSONField(required=False, write_only=True)
    deviceId    = serializers.CharField(required=False, write_only=True)

    # --- Credentials ---
    phone    = serializers.CharField(required=False, write_only=True)
    email    = serializers.EmailField(required=False, write_only=True)
    password = serializers.CharField(write_only=True)

    # --- Response ---
    refresh = serializers.CharField(read_only=True)
    access  = serializers.CharField(read_only=True)
    user    = serializers.JSONField(read_only=True)

    def validate(self, attrs):
        validate_email_or_phone_exist(attrs)

        email    = attrs.get("email")
        phone    = attrs.get("phone")
        password = attrs.get("password")

        user = (
            User.objects.filter(email=email).first()
            if email
            else User.objects.filter(phone=phone).first()
        )

        if user is None or not user.check_password(password):
            raise CustomValidationError({"message": "Invalid login credentials."})

        data = services.UserLoginService(user).authenticate()

        request = self.context.get("request")
        if request:
            services.save_session(request, user, login_method=1)

        return data


# ---------------------------------------------------------------------------
# SSO Base (plug-and-play)
# ---------------------------------------------------------------------------

class BaseAuthSerializer(serializers.Serializer):
    """
    Base serializer for all SSO login flows.

    Subclasses only need to implement ``get_user(validated_data)`` — the rest
    of the authentication pipeline (active check, validated_data enrichment)
    is handled here.
    """

    browserInfo = serializers.CharField(required=False, write_only=True)
    ipAddress   = serializers.CharField(required=False, write_only=True)
    osInfo      = serializers.CharField(required=False, write_only=True)
    timezone    = serializers.CharField(required=False, write_only=True)
    location    = serializers.JSONField(required=False, write_only=True)
    deviceId    = serializers.CharField(required=False, write_only=True)

    def get_user(self, validated_data) -> User:
        raise NotImplementedError("Subclasses must implement get_user().")

    def validate(self, validated_data):
        user = self.get_user(validated_data)

        if not user or not user.is_active:
            raise CustomValidationError(
                {"message": "No active account found with the given credentials."}
            )

        validated_data["user"] = user
        return validated_data


class SSOLoginSerializer(BaseAuthSerializer):
    """
    Plug-and-play SSO base: subclasses implement ``get_email_from_token``.

    To add a new provider (e.g. Apple):
      1. Subclass SSOLoginSerializer
      2. Set ``login_method`` (int, must match LoginMethodTypeChoice)
      3. Implement ``validate_access_token`` + ``get_email_from_token``
    """

    access_token = serializers.CharField(write_only=True)
    login_method: int = 1          # override in subclass

    def get_email_from_token(self, access_token: str) -> str:
        raise NotImplementedError("Subclasses must implement get_email_from_token().")

    def get_user(self, validated_data) -> User:
        email = self.get_email_from_token(validated_data["access_token"])
        try:
            user = User.objects.get(email=email)
        except User.DoesNotExist:
            user = User.objects.create_user(
                email=email, 
                password=User.objects.make_random_password()
            )

        request = self.context.get("request")
        if request:
            services.save_session(request, user, self.login_method)

        return user


# ---------------------------------------------------------------------------
# Google
# ---------------------------------------------------------------------------

class GoogleLoginSerializer(SSOLoginSerializer):
    """
    Verify a Google ID token and map it to a platform user.

    Platform must be sent so the correct OAuth client-id is selected.
    Supported values: ``web``, ``android``, ``ios``.
    """

    platform     = serializers.CharField(required=False)
    login_method = 2

    def validate_access_token(self, value: str) -> str:
        platform = self.initial_data.get("platform")

        client_id_map = {
            "web":     settings.GOOGLE_CLIENT_ID_WEB,
            "android": settings.GOOGLE_CLIENT_ID_ANDROID,
            "ios":     settings.GOOGLE_CLIENT_ID_IOS,
        }
        client_id = client_id_map.get(platform)
        if not client_id:
            raise CustomValidationError(
                {"message": "Invalid platform. Accepted: web, android, ios."}
            )

        try:
            idinfo = google_id_token.verify_oauth2_token(
                value, google_requests.Request(), client_id
            )
        except Exception:
            raise CustomValidationError({"message": "Invalid or expired Google token."})

        if idinfo.get("aud") != client_id:
            raise CustomValidationError({"message": "Token was not issued for this app."})
        if not idinfo.get("email_verified"):
            raise CustomValidationError({"message": "Google email is not verified."})

        self._google_email = idinfo.get("email")
        return value

    def get_email_from_token(self, access_token: str) -> str:
        return getattr(self, "_google_email", None)


# ---------------------------------------------------------------------------
# Facebook
# ---------------------------------------------------------------------------

class FacebookLoginSerializer(SSOLoginSerializer):
    """
    Verify a Facebook user access-token via the Graph API debug endpoint.
    """

    login_method = 3

    def validate_access_token(self, access_token: str) -> str:
        debug_url = (
            f"{settings.FACEBOOK_DEBUG_TOKEN_URL}"
            f"?input_token={access_token}"
            f"&access_token={settings.FACEBOOK_APP_ID}|{settings.FACEBOOK_APP_SECRET}"
        )
        debug_response = http_requests.get(debug_url).json()

        if "error" in debug_response or not debug_response.get("data", {}).get("is_valid"):
            raise CustomValidationError({"message": "Invalid or expired Facebook token."})

        if debug_response["data"].get("app_id") != settings.FACEBOOK_APP_ID:
            raise CustomValidationError({"message": "Token was not issued for this app."})

        return access_token

    def get_email_from_token(self, access_token: str) -> str:
        try:
            response = http_requests.get(
                f"{settings.FACEBOOK_USERINFO_URL}?access_token={access_token}&fields=email"
            )
            response.raise_for_status()
            return response.json().get("email")
        except Exception as exc:
            raise CustomValidationError({"message": str(exc)})


# ---------------------------------------------------------------------------
# LinkedIn
# ---------------------------------------------------------------------------

class LinkedinLoginSerializer(SSOLoginSerializer):
    """
    Verify a LinkedIn access-token via the LinkedIn introspection endpoint.
    """

    login_method = 4

    def validate_access_token(self, access_token: str) -> str:
        params = {
            "client_id":     settings.LINKEDIN_CLIENT_ID,
            "client_secret": settings.LINKEDIN_CLIENT_SECRET,
            "token":         access_token,
        }
        response = http_requests.post(settings.LINKEDIN_DEBUG_TOKEN_URL, data=params)
        data = response.json()
        if not data.get("active"):
            raise CustomValidationError({"message": "Invalid or expired LinkedIn token."})
        return access_token

    def get_email_from_token(self, access_token: str) -> str:
        try:
            headers  = {"Authorization": f"Bearer {access_token}"}
            response = http_requests.get(settings.LINKEDIN_USERINFO_URL, headers=headers)
            response.raise_for_status()
            return response.json().get("email")
        except Exception as exc:
            raise CustomValidationError({"message": str(exc)})


# ---------------------------------------------------------------------------
# Logout
# ---------------------------------------------------------------------------

class LogoutSerializer(serializers.Serializer):
    """Requires the refresh token so it can be blacklisted on logout."""
    refresh = serializers.CharField(
        help_text="The refresh token issued at login. Required to invalidate the session.",
    )
