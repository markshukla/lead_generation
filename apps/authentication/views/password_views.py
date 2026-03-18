"""
Password Reset Views
====================
Unauthenticated 3-step password-reset flow:
  Step 1: POST /password-reset/send-otp/
  Step 2: POST /password-reset/verify-otp/
  Step 3: POST /password-reset/reset/

  Resend: POST /password-reset/resend-otp/  (alias for step 1)
"""

from rest_framework import generics, status
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema

from apps.authentication import api_descriptions, serializers
from core import mixins
from core.throttles import AuthRateThrottle


@extend_schema(**api_descriptions.PASSWORD_RESET_SEND_OTP_DESCRIPTION)
class PasswordResetSendOTPAPIView(mixins.PublicAPIMixin, generics.CreateAPIView):
    serializer_class   = serializers.PasswordResetSendOTPSerializer
    throttle_classes   = [AuthRateThrottle]

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(
            {"success": True, "data": ser.send_otp()},
            status=status.HTTP_200_OK,
        )


@extend_schema(**api_descriptions.PASSWORD_RESET_VERIFY_OTP_DESCRIPTION)
class PasswordResetVerifyOTPAPIView(mixins.PublicAPIMixin, generics.CreateAPIView):
    serializer_class   = serializers.PasswordResetVerifyOTPSerializer
    throttle_classes   = [AuthRateThrottle]

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(
            {"success": True, "data": ser.verify_otp()},
            status=status.HTTP_200_OK,
        )


@extend_schema(**api_descriptions.PASSWORD_RESET_DESCRIPTION)
class PasswordResetAPIView(mixins.PublicAPIMixin, generics.CreateAPIView):
    serializer_class   = serializers.PasswordResetSerializer
    throttle_classes   = [AuthRateThrottle]

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(
            {"success": True, "data": ser.reset_password()},
            status=status.HTTP_200_OK,
        )


@extend_schema(**api_descriptions.RESEND_PASSWORD_RESET_OTP_DESCRIPTION)
class ResendPasswordResetOTPAPIView(PasswordResetSendOTPAPIView):
    """Alias for send-OTP (same logic, different URL for clarity)."""
    pass


@extend_schema(**api_descriptions.UPDATE_PASSWORD_DESCRIPTION)
class UpdatePasswordAPIView(generics.GenericAPIView):
    """Change password for an authenticated user."""

    serializer_class = serializers.UpdatePasswordSerializer

    def post(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        return Response(
            {"success": True, "data": ser.update_password()},
            status=status.HTTP_200_OK,
        )
