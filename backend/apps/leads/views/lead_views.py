"""
Lead Views
==========
"""

from rest_framework.decorators import action
from rest_framework.filters import SearchFilter, OrderingFilter
from drf_spectacular.utils import extend_schema, extend_schema_view

from apps.leads import selectors as lead_selectors
from apps.leads import services as lead_services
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
    LeadViewSet_id_DELETE,
)
from core import custom_pagination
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
    pagination_class = custom_pagination.CustomPagination

    filter_backends = [SearchFilter, OrderingFilter]
    search_fields   = [
        "first_name", "last_name",
        "email", "company_name",
        "company_domain", "phone",
    ]
    ordering_fields = ["created_at", "first_name", "last_name", "company_name", "status"]
    ordering        = ["-created_at"]

    def get_required_permission(self):
        if self.action == "export":
            return f"{self.permission_basename}.read"
        return super().get_required_permission()

    def get_queryset(self):
        company_id = self.request.headers.get("X-Company-Id") or None
        return lead_selectors.get_lead_queryset(user=self.request.user, company_id=company_id)

    def filter_queryset(self, queryset):
        qs = super().filter_queryset(queryset)
        if self.action not in ("list", "export"):
            return qs

        status_param = (self.request.query_params.get("status") or "").strip()
        if status_param:
            qs = qs.filter(status__iexact=status_param)
        return qs

    def get_serializer_class(self):
        if self.action == "list":
            return LeadListSerializer
        if self.action == "retrieve":
            return LeadDetailSerializer
        return LeadCreateUpdateSerializer

    def perform_create(self, serializer):
        instance = lead_services.create_lead(
            validated_data=serializer.validated_data,
            owner=self.request.user,
        )
        serializer.instance = instance

    def perform_update(self, serializer):
        lead_services.update_lead(
            instance=serializer.instance,
            validated_data=serializer.validated_data,
        )

    @extend_schema(
        tags=["Leads"],
        description="Export visible clients as CSV (same search/status filters as list).",
    )
    @action(detail=False, methods=["get"], url_path="export")
    def export(self, request):
        qs = self.filter_queryset(self.get_queryset())
        return lead_services.export_leads_csv(qs)
