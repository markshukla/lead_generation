"""
Profile Views
=============
Handles:
  - GET / PUT / PATCH profile (ProfileListAPIView)
  - Recent login-session activity (RecentActivityListAPIView)
  - Name update (UpdateNameAPIView)
  - Profile picture update (UpdateProfilePictureAPIView)
"""

from rest_framework import generics
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema

from apps.authentication import api_descriptions, selectors, serializers, services
from core import custom_pagination
from core.mixins import SuccessResponseEnvelopeMixin


@extend_schema(**api_descriptions.PROFILE_LIST_DESCRIPTION, methods=["GET"])
@extend_schema(**api_descriptions.PROFILE_UPDATE_DESCRIPTION, methods=["PUT", "PATCH", "POST"])
class ProfileListAPIView(SuccessResponseEnvelopeMixin, generics.RetrieveUpdateAPIView):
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
class RecentActivityListAPIView(SuccessResponseEnvelopeMixin, generics.ListAPIView):
    """List recent login sessions with distinct-device count and first-login timestamp."""

    serializer_class   = serializers.SessionSerializer
    pagination_class   = custom_pagination.CustomPagination

    def get_queryset(self):
        return selectors.get_session_queryset_for_user(user_id=self.request.user.id)

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)

        user_id = request.user.id
        distinct_devices = selectors.get_distinct_device_count(user_id=user_id)
        first_login = selectors.get_first_login(user_id=user_id)

        response.data = {
            "success": True,
            "data": {
                "sessions":               response.data,
                "distinct_devices_count": distinct_devices,
                "first_login":            first_login,
            },
        }
        return response


@extend_schema(**api_descriptions.UPDATE_NAME_DESCRIPTION)
class UpdateNameAPIView(SuccessResponseEnvelopeMixin, generics.GenericAPIView):
    serializer_class = serializers.UpdateNameSerializer

    def patch(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        data = services.update_user_name(
            user=request.user,
            first_name=ser.validated_data.get("first_name"),
            last_name=ser.validated_data.get("last_name"),
            request=request,
        )
        return Response(data)


@extend_schema(**api_descriptions.UPDATE_PROFILE_PICTURE_DESCRIPTION)
class UpdateProfilePictureAPIView(SuccessResponseEnvelopeMixin, generics.GenericAPIView):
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
        payload = services.update_profile_picture(
            user=request.user,
            profile_picture=ser.validated_data.get("profile_picture"),
            request=request,
        )
        return Response(payload)
