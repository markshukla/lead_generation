"""
Lead Views
==========
"""

from rest_framework.filters import SearchFilter, OrderingFilter
from drf_spectacular.utils import extend_schema, extend_schema_view

from apps.leads.models import Lead
from apps.leads.serializers import (
    LeadListSerializer,
    LeadDetailSerializer,
    LeadCreateUpdateSerializer,
)
from apps.leads.api_descriptions import (
    LeadViewSet_GET,
    LeadViewSet_POST,
    LeadViewSet_id_GET,
    LeadViewSet_id_PUT,
    LeadViewSet_id_PATCH,
    LeadViewSet_id_PATCH,
    LeadViewSet_id_DELETE,
)
from core.mixins import PermissionBaseViewSet


@extend_schema_view(
    list=extend_schema(**LeadViewSet_GET),
    create=extend_schema(**LeadViewSet_POST),
    retrieve=extend_schema(**LeadViewSet_id_GET),
    update=extend_schema(**LeadViewSet_id_PUT),
    partial_update=extend_schema(**LeadViewSet_id_PATCH),
    destroy=extend_schema(**LeadViewSet_id_DELETE),
)
class LeadViewSet(PermissionBaseViewSet):
    """
    CRUD ViewSet for Lead — scoped to the requesting user's own leads.

    Query filters:
      ?search=<term>    → searches name, email, company
      ?status=<value>   → filter by status (new / active / dormant …)
      ?ordering=<field> → e.g. -created_at, company_name
    """
    
    permission_basename = "lead"

    filter_backends = [SearchFilter, OrderingFilter]
    search_fields   = [
        "first_name", "last_name",
        "email", "company_name",
        "company_domain", "phone",
    ]
    ordering_fields = ["created_at", "first_name", "last_name", "company_name", "status"]
    ordering_fields = ["created_at", "first_name", "last_name", "company_name", "status"]
    ordering        = ["-created_at"]

    def get_queryset(self):
        user = self.request.user
        if user.is_authenticated:
            return Lead.objects.select_related("owner").filter(owner=user).order_by("-created_at")
        return Lead.objects.none()

    def get_serializer_class(self):
        if self.action == "list":
            return LeadListSerializer
        if self.action == "retrieve":
            return LeadDetailSerializer
        return LeadCreateUpdateSerializer

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)
