"""
Contact Update Views
====================
Authenticated 3-step flow to change email or phone:
  Step 1: POST /profile/contact/send-otp/   → UpdateEmailRequestAPIView
  Step 2: POST /profile/contact/verify/     → UpdateEmailVerifyAPIView
  Step 3: POST /profile/contact/update/     → UpdateProfileWithTokenAPIView
"""

from rest_framework import generics, status
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema

from apps.authentication import api_descriptions, serializers


@extend_schema(**api_descriptions.UPDATE_CONTACT_REQUEST_DESCRIPTION)
class UpdateEmailRequestAPIView(generics.CreateAPIView):
    """Step 1 — send OTP to new email or phone."""

    serializer_class = serializers.UpdateContactRequestSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        return Response(
            {"success": True, "data": ser.send_otp()},
            status=status.HTTP_200_OK,
        )


@extend_schema(**api_descriptions.UPDATE_CONTACT_VERIFY_DESCRIPTION)
class UpdateEmailVerifyAPIView(generics.CreateAPIView):
    """Step 2 — verify OTP, receive temp_token."""

    serializer_class = serializers.UpdateContactVerifySerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        return Response(
            {"success": True, "data": ser.verify_otp_and_get_token()},
            status=status.HTTP_200_OK,
        )


@extend_schema(**api_descriptions.UPDATE_CONTACT_WITH_TOKEN_DESCRIPTION)
class UpdateProfileWithTokenAPIView(generics.CreateAPIView):
    """Step 3 — consume token and update email/phone."""

    serializer_class = serializers.UpdateContactWithTokenSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        return Response(
            {"success": True, "data": ser.update_contact_with_token()},
            status=status.HTTP_200_OK,
        )
