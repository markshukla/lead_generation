"""
Account Deletion Views
======================
Authenticated flows for deleting a user account:
  - Submit reason:         POST /account/delete/reason/
  - Verify phone+password: POST /account/delete/phone-password/
  - Verify email/Google:   POST /account/delete/email-google/
"""

from rest_framework import generics, status
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema

from apps.authentication import api_descriptions, serializers
from core.mixins import SuccessResponseEnvelopeMixin


@extend_schema(**api_descriptions.DELETE_ACCOUNT_REASON_DESCRIPTION)
class DeleteAccountReasonAPIView(SuccessResponseEnvelopeMixin, generics.CreateAPIView):
    serializer_class = serializers.DeleteAccountReasonSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        return Response(
            {"success": True, "data": ser.save_reason()},
            status=status.HTTP_200_OK,
        )


@extend_schema(**api_descriptions.DELETE_ACCOUNT_PHONE_PASSWORD_DESCRIPTION)
class DeleteAccountPhonePasswordAPIView(SuccessResponseEnvelopeMixin, generics.CreateAPIView):
    serializer_class = serializers.DeleteAccountPhonePasswordSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        return Response(
            {"success": True, "data": ser.delete_account_with_phone_password()},
            status=status.HTTP_200_OK,
        )


@extend_schema(**api_descriptions.DELETE_ACCOUNT_EMAIL_GOOGLE_DESCRIPTION)
class DeleteAccountEmailGoogleAPIView(SuccessResponseEnvelopeMixin, generics.CreateAPIView):
    serializer_class = serializers.DeleteAccountEmailGoogleSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        return Response(
            {"success": True, "data": ser.delete_account_with_email_google()},
            status=status.HTTP_200_OK,
        )
