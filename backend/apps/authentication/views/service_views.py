"""
Service-to-service views: called by other backends (e.g. BDMRecruitScrapper), not by browsers.

They don't use a user's JWT. The caller sends the shared key from ``SERVICE_API_KEY`` in the
``X-Service-Key`` header. When ``SERVICE_API_KEY`` is empty these endpoints are switched off.
"""

import hmac

from django.conf import settings
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.authentication.models import User


class HasServiceApiKey(BasePermission):
    """Allows the request only when ``X-Service-Key`` matches ``settings.SERVICE_API_KEY``."""

    message = "A valid X-Service-Key header is required."

    def has_permission(self, request, view):
        expected = getattr(settings, "SERVICE_API_KEY", "") or ""
        if not expected:
            self.message = "The service API is switched off (SERVICE_API_KEY is empty)."
            return False
        given = request.headers.get("X-Service-Key", "") or ""
        return hmac.compare_digest(given.encode(), expected.encode())


class ServiceUserSerializer(serializers.ModelSerializer):
    full_name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ("id", "first_name", "last_name", "full_name", "email", "designation")
        read_only_fields = fields

    def get_full_name(self, user):
        return " ".join(p for p in (user.first_name, user.last_name) if p).strip() or user.email


class ServiceUserListAPIView(APIView):
    """
    Active users, for assignee dropdowns in other services (job owner, candidate coordinator).

    ``company_id`` (optional) limits the list to that company's active members.
    """

    authentication_classes = []
    permission_classes = [HasServiceApiKey]

    @extend_schema(
        tags=["Authentication"],
        summary="List active users (service-to-service)",
        description=(
            "For other backends, authenticated with the shared ``X-Service-Key`` header "
            "(``SERVICE_API_KEY`` setting) instead of a user token. Returns active users "
            "ordered by name; ``company_id`` limits the list to that company's active members."
        ),
        parameters=[
            OpenApiParameter("X-Service-Key", str, OpenApiParameter.HEADER, required=True),
            OpenApiParameter("company_id", str, OpenApiParameter.QUERY, required=False),
        ],
        responses={200: ServiceUserSerializer(many=True)},
    )
    def get(self, request):
        users = User.objects.filter(is_active=True)
        company_id = request.query_params.get("company_id")
        if company_id:
            if not company_id.isdigit():
                return Response({"success": False, "message": "company_id must be a whole number."}, status=400)
            users = users.filter(
                memberships__company_id=company_id,
                memberships__is_active=True,
            ).distinct()
        users = users.order_by("first_name", "last_name", "email")
        return Response({"success": True, "data": ServiceUserSerializer(users, many=True).data})
