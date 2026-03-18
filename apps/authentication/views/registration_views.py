"""
Registration Views
==================
"""

from rest_framework import generics, status
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema

from apps.authentication import api_descriptions, serializers
from core.mixins import PublicAPIMixin
from core.throttles import AuthRateThrottle


@extend_schema(**api_descriptions.USER_REGISTRATION_DESCRIPTION)
class UserRegistrationAPIView(PublicAPIMixin, generics.CreateAPIView):
    """Create a new user account (requires prior OTP verification token)."""

    throttle_classes   = [AuthRateThrottle]
    serializer_class   = serializers.UserCreateSerializer

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(
            {"success": True, "data": {"message": "User registered successfully."}},
            status=status.HTTP_201_CREATED,
        )
