"""
SSO Handoff & Service Directory Views
=====================================
  - POST /auth/sso/handoff/    (authenticated user -> short-lived single-use SSO code)
  - POST /auth/sso/exchange/   (server-to-server X-Service-Key -> verified identity & RBAC)
  - GET  /auth/service/users/  (server-to-server X-Service-Key -> active users for BDM)
"""

from django.contrib.auth.models import AnonymousUser
from rest_framework import generics, status
from rest_framework.authentication import BaseAuthentication
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.authentication import serializers, services
from core.mixins import SuccessResponseEnvelopeMixin


class ServiceKeyAuthentication(BaseAuthentication):
    """Server-to-server authentication via X-Service-Key header (returns 401 on failure)."""

    def authenticate(self, request):
        services.verify_service_key(request.headers.get("X-Service-Key"))
        return (AnonymousUser(), "service-key")

    def authenticate_header(self, request):
        return "ServiceKey"


class SsoHandoffAPIView(SuccessResponseEnvelopeMixin, APIView):
    """Issue a short-lived, single-use SSO handoff code for BDMRecruitScrapper."""

    def post(self, request):
        company_id = request.headers.get("X-Company-Id")
        data = services.create_sso_handoff(
            user=request.user,
            company_id_header=company_id,
        )
        return Response(data, status=status.HTTP_200_OK)


class SsoExchangeAPIView(SuccessResponseEnvelopeMixin, generics.GenericAPIView):
    """Server-to-server one-time code exchange authenticated by X-Service-Key."""

    authentication_classes = [ServiceKeyAuthentication]
    permission_classes = []
    serializer_class = serializers.SsoExchangeSerializer

    def post(self, request):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = services.exchange_sso_code(code=ser.validated_data["code"])
        return Response(data, status=status.HTTP_200_OK)


class ServiceUserListAPIView(SuccessResponseEnvelopeMixin, APIView):
    """Server-to-server user directory authenticated by X-Service-Key."""

    authentication_classes = [ServiceKeyAuthentication]
    permission_classes = []

    def get(self, request):
        company_id = request.query_params.get("company_id")
        users = services.list_service_users(company_id=company_id)
        return Response(users, status=status.HTTP_200_OK)
