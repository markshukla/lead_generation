"""
Profile Views
=============
Handles:
  - GET / PUT / PATCH profile (ProfileListAPIView)
  - Recent login-session activity (RecentActivityListAPIView)
  - Name update (UpdateNameAPIView)
  - Profile picture update (UpdateProfilePictureAPIView)
"""

from django.db.models import Min
from rest_framework import generics, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema, extend_schema_view

from apps.authentication import api_descriptions, serializers, models
from core import custom_pagination


@extend_schema(**api_descriptions.PROFILE_LIST_DESCRIPTION, methods=["GET"])
@extend_schema(**api_descriptions.PROFILE_UPDATE_DESCRIPTION, methods=["PUT", "PATCH", "POST"])
class ProfileListAPIView(generics.RetrieveUpdateAPIView):
    """
    GET  → retrieve authenticated user's profile.
    PUT / PATCH / POST → update profile (POST treated as PATCH for legacy compat).
    """

    serializer_class = serializers.PersonalInfoSerializer

    def get_object(self):
        return self.request.user

    def post(self, request, *args, **kwargs):
        # Legacy: POST was used as PATCH.
        return self.partial_update(request, *args, **kwargs)


@extend_schema(**api_descriptions.RECENT_ACTIVITY_DESCRIPTION)
class RecentActivityListAPIView(generics.ListAPIView):
    """List recent login sessions with distinct-device count and first-login timestamp."""

    serializer_class   = serializers.SessionSerializer
    pagination_class   = custom_pagination.CustomPagination

    def get_queryset(self):
        return (
            models.Session.objects
            .select_related("user")
            .filter(user_id=self.request.user.id)
            .order_by("-start_time")
        )

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)

        user_id = request.user.id

        distinct_devices = (
            models.Session.objects
            .filter(user_id=user_id, device_id__isnull=False)
            .values("device_id")
            .distinct()
            .count()
        )
        first_login = models.Session.objects.filter(user_id=user_id).aggregate(
            first_login=Min("start_time")
        )["first_login"]

        response.data = {
            "sessions":               response.data,
            "distinct_devices_count": distinct_devices,
            "first_login":            first_login,
        }
        return response


@extend_schema(**api_descriptions.UPDATE_NAME_DESCRIPTION)
class UpdateNameAPIView(generics.GenericAPIView):
    serializer_class = serializers.UpdateNameSerializer

    def patch(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        return ser.update_name()


@extend_schema(**api_descriptions.UPDATE_PROFILE_PICTURE_DESCRIPTION)
class UpdateProfilePictureAPIView(generics.GenericAPIView):
    serializer_class = serializers.UpdateProfilePictureSerializer

    def patch(self, request, *args, **kwargs):
        data = request.data.copy()

        # Normalise null-ish strings to actual None before validation.
        if "profile_picture" in data:
            val = data.get("profile_picture")
            if val is not None:
                cleaned = str(val).strip("\"'")
                if cleaned.lower() in ("null", "none", ""):
                    data["profile_picture"] = None

        ser = self.get_serializer(data=data, context={"request": request})
        ser.is_valid(raise_exception=True)
        return ser.update_profile_picture()
