"""
Candidate Views
===============
Uses a ModelViewSet with:
  - Per-action serializer selection
  - Service-layer delegation for writes
  - Bulk status-update actions
  - CSV export endpoint
"""

import logging

from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.filters import SearchFilter, OrderingFilter
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema, extend_schema_view

from apps.candidates import selectors
from apps.candidates import services
from apps.candidates.api_descriptions import (
    CandidateAPIView_GET,
    CandidateAPIView_RETRIEVE,
    CandidateAPIView_POST,
    CandidateAPIView_PUT,
    CandidateAPIView_PATCH,
    CandidateAPIView_DELETE,
)
from apps.candidates.choices import CandidateStatus
from apps.candidates.models import Candidate
from apps.candidates.serializers import (
    CandidateListSerializer,
    CandidateDetailSerializer,
    CandidateCreateUpdateSerializer,
)
from core.mixins import SuccessResponseEnvelopeMixin

logger = logging.getLogger(__name__)


@extend_schema_view(
    list=extend_schema(**CandidateAPIView_GET),
    retrieve=extend_schema(**CandidateAPIView_RETRIEVE),
    create=extend_schema(**CandidateAPIView_POST),
    update=extend_schema(**CandidateAPIView_PUT),
    partial_update=extend_schema(**CandidateAPIView_PATCH),
    destroy=extend_schema(**CandidateAPIView_DELETE),
)
class CandidateViewSet(SuccessResponseEnvelopeMixin, viewsets.ModelViewSet):
    """
    Full CRUD ViewSet for Candidate.

    Serializer selection per action:
      list           → CandidateListSerializer      (lightweight)
      retrieve       → CandidateDetailSerializer     (full read)
      create/update  → CandidateCreateUpdateSerializer (write)

    Extra actions:
      POST /candidates/{id}/update-status/   → single status update
      GET  /candidates/export/               → CSV download
    """


    filter_backends    = [SearchFilter, OrderingFilter]
    search_fields      = [
        "full_name",
        "primary_email", "phone",
        "current_company", "current_designation", "industry_designation",
        "skills",
    ]
    ordering_fields    = ["created_at", "full_name", "status", "years_of_experience"]
    ordering           = ["-created_at"]

    def get_queryset(self):
        return selectors.get_candidate_queryset(user=self.request.user)

    def get_serializer_class(self):
        if self.action == "list":
            return CandidateListSerializer
        if self.action in ("create", "update", "partial_update"):
            return CandidateCreateUpdateSerializer
        return CandidateDetailSerializer

    # ------------------------------------------------------------------
    # Write overrides — delegate to service layer
    # ------------------------------------------------------------------

    def perform_create(self, serializer):
        services.create_candidate(
            validated_data=serializer.validated_data,
            owner=self.request.user,
        )

    def perform_update(self, serializer):
        services.update_candidate(
            instance=serializer.instance,
            validated_data=serializer.validated_data,
        )

    # ------------------------------------------------------------------
    # Extra actions
    # ------------------------------------------------------------------

    @extend_schema(
        tags=["Candidates"],
        description="Update the status of a single candidate.",
        request={"application/json": {"type": "object", "properties": {"status": {"type": "string"}}}},
    )
    @action(detail=True, methods=["post"], url_path="update-status")
    def update_status(self, request, pk=None):
        candidate  = self.get_object()
        new_status = request.data.get("status")

        valid_statuses = [s.value for s in CandidateStatus]
        if new_status not in valid_statuses:
            return Response(
                {"success": False, "error": {"code": "VALIDATION_ERROR", "message": f"Invalid status. Choices: {valid_statuses}"}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        services.update_candidate_status(instance=candidate, new_status=new_status)
        return Response(
            {"success": True, "data": {"message": f"Status updated to '{new_status}'.", "id": candidate.id}},
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        tags=["Candidates"],
        description="Export all visible candidates as a CSV file.",
    )
    @action(detail=False, methods=["get"], url_path="export")
    def export(self, request):
        qs = self.get_queryset()
        return services.export_candidates_csv(qs)
