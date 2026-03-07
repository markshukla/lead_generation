"""
Registration Views
==================
"""

from rest_framework import generics, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema, extend_schema_view

from apps.authentication import api_descriptions, serializers


@extend_schema(**api_descriptions.USER_REGISTRATION_DESCRIPTION)
class UserRegistrationAPIView(generics.CreateAPIView):
    """Create a new user account (requires prior OTP verification token)."""

    permission_classes = [AllowAny]
    serializer_class   = serializers.UserCreateSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(
            {"message": "User registered successfully."},
            status=status.HTTP_201_CREATED,
        )
