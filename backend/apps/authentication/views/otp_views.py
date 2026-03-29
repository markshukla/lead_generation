"""
OTP Views
=========
Handles email/phone OTP generation and verification.
"""

from rest_framework import generics, status
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema

from apps.authentication import api_descriptions, serializers
from core.mixins import PublicAPIMixin
from core.throttles import AuthRateThrottle


@extend_schema(**api_descriptions.GENERATE_EMAIL_OTP_DESCRIPTION)
class GenerateEmailOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
    throttle_classes   = [AuthRateThrottle]
    serializer_class   = serializers.EmailVerifySerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(
            {"success": True, "data": ser.generate_otp()},
            status=status.HTTP_200_OK,
        )


@extend_schema(**api_descriptions.GENERATE_PHONE_OTP_DESCRIPTION)
class GeneratePhoneOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
    throttle_classes   = [AuthRateThrottle]
    serializer_class   = serializers.PhoneVerifySerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(
            {"success": True, "data": ser.generate_otp()},
            status=status.HTTP_200_OK,
        )


@extend_schema(**api_descriptions.VERIFY_OTP_DESCRIPTION)
class VerifyOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
    throttle_classes   = [AuthRateThrottle]
    serializer_class   = serializers.OTPVerifySerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(
            {"success": True, "data": ser.verify_otp()},
            status=status.HTTP_200_OK,
        )


# Resend endpoints are functional aliases of the generation views.
@extend_schema(**api_descriptions.RESEND_EMAIL_OTP_DESCRIPTION)
class ResendEmailOTPAPIView(GenerateEmailOTPAPIView):
    pass


@extend_schema(**api_descriptions.RESEND_PHONE_OTP_DESCRIPTION)
class ResendPhoneOTPAPIView(GeneratePhoneOTPAPIView):
    pass
