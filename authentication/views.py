import logging

from django.db.models import Min
from django.utils import timezone

from rest_framework import generics, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenRefreshView, TokenVerifyView

from authentication import api_descriptions, serializers, services, models
from drf_spectacular.utils import extend_schema_view, extend_schema

logger = logging.getLogger(__name__)


# =====================================================
# EMAIL/PHONE PASSWORD LOGIN
# =====================================================


@extend_schema_view(
    post=extend_schema(**api_descriptions.CUSTOM_JWT_LOGIN_DESCRIPTION),
)
class CustomTokenObtainPairView(generics.CreateAPIView):
    """Email/Phone + password login.

    Uses serializers.CustomTokenObtainPairSerializer which returns token dict + user dict.
    """

    permission_classes = [AllowAny]
    serializer_class = serializers.CustomTokenObtainPairSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(ser.validated_data, status=status.HTTP_200_OK)


# =====================================================
# SSO LOGIN (Google/Facebook/LinkedIn)
# =====================================================


class BaseLoginAPIView(generics.CreateAPIView):
    """Common login flow:

    - Validate SSO token -> serializer returns validated_data["user"]
    - Issue JWTs via services.UserLoginService
    """

    permission_classes = [AllowAny]
    serializer_class = None  # must be set in subclass

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)

        user = ser.validated_data["user"]
        data = services.UserLoginService(user).authenticate()
        data["message"] = "Logged in successfully."

        return Response(data, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(**api_descriptions.GoogleLoginAPIView_POST),
)
class GoogleLoginAPIView(BaseLoginAPIView):
    serializer_class = serializers.GoogleLoginSerializer


@extend_schema_view(
    post=extend_schema(**api_descriptions.FacebookLoginAPIView_POST),
)
class FacebookLoginAPIView(BaseLoginAPIView):
    serializer_class = serializers.FacebookLoginSerializer


@extend_schema_view(
    post=extend_schema(**api_descriptions.LinkedinLoginAPIView_POST),
)
class LinkedinLoginAPIView(BaseLoginAPIView):
    serializer_class = serializers.LinkedinLoginSerializer


# =====================================================
# LOGOUT / TOKEN HELPERS
# =====================================================


@extend_schema_view(
    post=extend_schema(**api_descriptions.CUSTOM_LOGOUT_DESCRIPTION),
)
class CustomLogoutView(generics.GenericAPIView):
    """Logout current user by ending active sessions.

    Note: JWT tokens are not revoked unless you enable SimpleJWT blacklisting.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request, *args, **kwargs):
        models.Session.objects.filter(
            user=request.user,
            end_time__gte=timezone.now(),
        ).update(end_time=timezone.now())
        return Response({"message": "Logged out successfully."}, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(**api_descriptions.TOKEN_VERIFY_DESCRIPTION),
)
class CustomTokenVerifyView(TokenVerifyView):
    """Uses SimpleJWT default token verify behavior."""

    permission_classes = [AllowAny]


@extend_schema_view(
    post=extend_schema(**api_descriptions.TOKEN_REFRESH_DESCRIPTION),
)
class CustomTokenRefreshView(TokenRefreshView):
    """Refresh token + extend session end-time (best-effort)."""

    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        response = super().post(request, *args, **kwargs)

        if response.status_code == 200:
            refresh_token = request.data.get("refresh")
            if refresh_token:
                try:
                    token = RefreshToken(refresh_token)
                    user_id = token["user_id"]
                    services.extend_session_end_time(user_id)
                except Exception as exc:
                    logger.warning("Failed to extend session end time on refresh: %s", exc)

        return response


# =====================================================
# OTP
# =====================================================


@extend_schema_view(
    post=extend_schema(**api_descriptions.GENERATE_EMAIL_OTP_DESCRIPTION),
)
class GenerateEmailOTPAPIView(generics.CreateAPIView):
    permission_classes = [AllowAny]
    serializer_class = serializers.EmailVerifySerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.generate_otp()  # dict
        return Response(data, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(**api_descriptions.GENERATE_PHONE_OTP_DESCRIPTION),
)
class GeneratePhoneOTPAPIView(generics.CreateAPIView):
    permission_classes = [AllowAny]
    serializer_class = serializers.PhoneVerifySerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.generate_otp()  # dict
        return Response(data, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(**api_descriptions.VERIFY_OTP_DESCRIPTION),
)
class VerifyOTPAPIView(generics.CreateAPIView):
    permission_classes = [AllowAny]
    serializer_class = serializers.OTPVerifySerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.verify_otp()  # dict -> {message, token}
        return Response(data, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(**api_descriptions.RESEND_EMAIL_OTP_DESCRIPTION),
)
class ResendEmailOTPAPIView(GenerateEmailOTPAPIView):
    pass


@extend_schema_view(
    post=extend_schema(**api_descriptions.RESEND_PHONE_OTP_DESCRIPTION),
)
class ResendPhoneOTPAPIView(GeneratePhoneOTPAPIView):
    pass


# =====================================================
# REGISTRATION
# =====================================================


@extend_schema_view(
    post=extend_schema(**api_descriptions.USER_REGISTRATION_DESCRIPTION),
)
class UserRegistrationAPIView(generics.CreateAPIView):
    permission_classes = [AllowAny]
    serializer_class = serializers.UserCreateSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response({"message": "User registered successfully."}, status=status.HTTP_201_CREATED)


# =====================================================
# PROFILE
# =====================================================


@extend_schema_view(
    get=extend_schema(**api_descriptions.PROFILE_LIST_DESCRIPTION),
    put=extend_schema(**api_descriptions.PROFILE_UPDATE_DESCRIPTION),
    patch=extend_schema(**api_descriptions.PROFILE_UPDATE_DESCRIPTION),
    post=extend_schema(**api_descriptions.PROFILE_UPDATE_DESCRIPTION),
)
class ProfileListAPIView(generics.RetrieveUpdateAPIView):
    """GET: retrieve current user profile.

    PUT/PATCH: update current user profile.
    POST: treated as PATCH (backward compatibility).
    """

    permission_classes = [IsAuthenticated]
    serializer_class = serializers.PersonalInfoSerializer

    def get_object(self):
        return self.request.user

    def post(self, request, *args, **kwargs):
        return self.partial_update(request, *args, **kwargs)


@extend_schema_view(
    get=extend_schema(**api_descriptions.RECENT_ACTIVITY_DESCRIPTION),
)
class RecentActivityListAPIView(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = serializers.SessionSerializer
    pagination_class = None

    def get_queryset(self):
        return (
            models.Session.objects.select_related("user")
            .filter(user_id=self.request.user.id)
            .order_by("-start_time")
        )

    def list(self, request, *args, **kwargs):
        # DRF returns a list when pagination is disabled; wrap it in an object
        response = super().list(request, *args, **kwargs)

        user_id = request.user.id
        distinct_devices_count = (
            models.Session.objects.filter(user_id=user_id, device_id__isnull=False)
            .values("device_id")
            .distinct()
            .count()
        )
        first_login = models.Session.objects.filter(user_id=user_id).aggregate(
            first_login=Min("start_time")
        )["first_login"]

        response.data = {
            "sessions": response.data,
            "distinct_devices_count": distinct_devices_count,
            "first_login": first_login,
        }
        return response


# =====================================================
# PASSWORD RESET
# =====================================================


@extend_schema_view(
    post=extend_schema(**api_descriptions.PASSWORD_RESET_SEND_OTP_DESCRIPTION),
)
class PasswordResetSendOTPAPIView(generics.CreateAPIView):
    permission_classes = [AllowAny]
    serializer_class = serializers.PasswordResetSendOTPSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.send_otp()  # dict
        return Response(data, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(**api_descriptions.PASSWORD_RESET_VERIFY_OTP_DESCRIPTION),
)
class PasswordResetVerifyOTPAPIView(generics.CreateAPIView):
    permission_classes = [AllowAny]
    serializer_class = serializers.PasswordResetVerifyOTPSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.verify_otp()
        return Response(data, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(**api_descriptions.PASSWORD_RESET_DESCRIPTION),
)
class PasswordResetAPIView(generics.CreateAPIView):
    permission_classes = [AllowAny]
    serializer_class = serializers.PasswordResetSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.reset_password()  # dict
        return Response(data, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(**api_descriptions.RESEND_PASSWORD_RESET_OTP_DESCRIPTION),
)
class ResendPasswordResetOTPAPIView(PasswordResetSendOTPAPIView):
    pass


# =====================================================
# CONTACT UPDATE (EMAIL/PHONE) - authenticated
# =====================================================


@extend_schema_view(
    post=extend_schema(**api_descriptions.UPDATE_EMAIL_REQUEST_DESCRIPTION),
)
class UpdateEmailRequestAPIView(generics.CreateAPIView):
    """Step 1: send OTP to new email OR new phone (auto-detect by input)."""

    permission_classes = [IsAuthenticated]
    serializer_class = serializers.UpdateContactRequestSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        data = ser.send_otp()  # dict
        return Response(data, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(**api_descriptions.UPDATE_EMAIL_VERIFY_DESCRIPTION),
)
class UpdateEmailVerifyAPIView(generics.CreateAPIView):
    """Step 2: verify OTP -> returns temp token."""

    permission_classes = [IsAuthenticated]
    serializer_class = serializers.UpdateContactVerifySerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        data = ser.verify_otp_and_get_token()
        return Response(data, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(**api_descriptions.UPDATE_EMAIL_WITH_TOKEN_DESCRIPTION),
)
class UpdateProfileWithTokenAPIView(generics.CreateAPIView):
    """Step 3: consume token and update email/phone."""

    permission_classes = [IsAuthenticated]
    serializer_class = serializers.UpdateContactWithTokenSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        data = ser.update_contact_with_token()  # dict
        return Response(data, status=status.HTTP_200_OK)


# =====================================================
# UPDATE PASSWORD (authenticated)
# =====================================================


@extend_schema_view(
    post=extend_schema(**api_descriptions.UPDATE_PASSWORD_DESCRIPTION),
)
class UpdatePasswordAPIView(generics.GenericAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = serializers.UpdatePasswordSerializer

    def post(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        data = ser.update_password()  # dict
        return Response(data, status=status.HTTP_200_OK)


# =====================================================
# DELETE ACCOUNT FLOWS
# =====================================================


@extend_schema_view(
    post=extend_schema(**api_descriptions.DELETE_ACCOUNT_REASON_DESCRIPTION),
)
class DeleteAccountReasonAPIView(generics.CreateAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = serializers.DeleteAccountReasonSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        data = ser.save_reason()  # dict
        return Response(data, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(**api_descriptions.DELETE_ACCOUNT_PHONE_PASSWORD_DESCRIPTION),
)
class DeleteAccountPhonePasswordAPIView(generics.CreateAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = serializers.DeleteAccountPhonePasswordSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        data = ser.delete_account_with_phone_password()  # dict
        return Response(data, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(**api_descriptions.DELETE_ACCOUNT_EMAIL_GOOGLE_DESCRIPTION),
)
class DeleteAccountEmailGoogleAPIView(generics.CreateAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = serializers.DeleteAccountEmailGoogleSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        data = ser.delete_account_with_email_google()  # dict
        return Response(data, status=status.HTTP_200_OK)


# =====================================================
# LEGACY PROFILE UPDATE ENDPOINTS
# =====================================================


@extend_schema_view(
    patch=extend_schema(**api_descriptions.UPDATE_NAME_DESCRIPTION),
)
class UpdateNameAPIView(generics.GenericAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = serializers.UpdateNameSerializer

    def patch(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        # serializer returns Response already (as per your current design)
        return ser.update_name()


@extend_schema_view(
    patch=extend_schema(**api_descriptions.UPDATE_PROFILE_PICTURE_DESCRIPTION),
)
class UpdateProfilePictureAPIView(generics.GenericAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = serializers.UpdateProfilePictureSerializer

    def patch(self, request, *args, **kwargs):
        data = request.data.copy()

        # Backward-compatible cleanup for clients sending "null" as a string
        if "profile_picture" in data:
            val = data.get("profile_picture")
            if val is not None:
                cleaned = str(val).strip("\"'")
                if cleaned.lower() in ("null", "none", ""):
                    data["profile_picture"] = None

        ser = self.get_serializer(data=data, context={"request": request})
        ser.is_valid(raise_exception=True)
        return ser.update_profile_picture()


