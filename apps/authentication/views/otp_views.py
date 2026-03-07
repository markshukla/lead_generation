"""
OTP Views
=========
Handles email/phone OTP generation and verification.
"""

from rest_framework import generics, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema, extend_schema_view

from apps.authentication import api_descriptions, serializers


@extend_schema(**api_descriptions.GENERATE_EMAIL_OTP_DESCRIPTION)
class GenerateEmailOTPAPIView(generics.CreateAPIView):
    permission_classes = [AllowAny]
    serializer_class   = serializers.EmailVerifySerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(ser.generate_otp(), status=status.HTTP_200_OK)


@extend_schema(**api_descriptions.GENERATE_PHONE_OTP_DESCRIPTION)
class GeneratePhoneOTPAPIView(generics.CreateAPIView):
    permission_classes = [AllowAny]
    serializer_class   = serializers.PhoneVerifySerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(ser.generate_otp(), status=status.HTTP_200_OK)


@extend_schema(**api_descriptions.VERIFY_OTP_DESCRIPTION)
class VerifyOTPAPIView(generics.CreateAPIView):
    permission_classes = [AllowAny]
    serializer_class   = serializers.OTPVerifySerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        return Response(ser.verify_otp(), status=status.HTTP_200_OK)


# Resend endpoints are functional aliases of the generation views.
@extend_schema(**api_descriptions.RESEND_EMAIL_OTP_DESCRIPTION)
class ResendEmailOTPAPIView(GenerateEmailOTPAPIView):
    pass


@extend_schema(**api_descriptions.RESEND_PHONE_OTP_DESCRIPTION)
class ResendPhoneOTPAPIView(GeneratePhoneOTPAPIView):
    pass
