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
from rest_framework.filters import OrderingFilter
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema, extend_schema_view, OpenApiParameter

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


    filter_backends    = [OrderingFilter]
    ordering_fields    = ["created_at", "full_name", "status", "years_of_experience"]
    ordering           = ["-created_at"]

    def get_queryset(self):
        return selectors.get_candidate_list_queryset(user=self.request.user)

    def filter_queryset(self, queryset):
        qs = super().filter_queryset(queryset)
        if self.action in ("list", "export"):
            qs = selectors.apply_candidate_filters(qs, self.request.query_params)
        return qs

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
        description="Export visible candidates as CSV (same filters as list).",
    )
    @action(detail=False, methods=["get"], url_path="export")
    def export(self, request):
        qs = self.filter_queryset(self.get_queryset())
        return services.export_candidates_csv(qs)

    @extend_schema(
        tags=["Candidates"],
        description="Distinct autosuggest values for filter fields (same visibility as list).",
        parameters=[
            OpenApiParameter(
                name="field",
                type=str,
                location=OpenApiParameter.QUERY,
                required=True,
                description="One of: full_name, designation, skill, notice_period",
            ),
            OpenApiParameter(
                name="q",
                type=str,
                location=OpenApiParameter.QUERY,
                required=True,
                description="Substring (minimum 2 characters).",
            ),
            OpenApiParameter(
                name="limit",
                type=int,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Max suggestions (default 10, max 25).",
            ),
        ],
    )
    @action(detail=False, methods=["get"], url_path="suggest")
    def suggest(self, request):
        field = (request.query_params.get("field") or "").strip()
        q = (request.query_params.get("q") or "").strip()
        raw_limit = request.query_params.get("limit")
        limit = 10
        if raw_limit is not None and str(raw_limit).strip() != "":
            try:
                limit = int(raw_limit)
            except (TypeError, ValueError):
                limit = 10

        allowed = {"full_name", "designation", "skill", "notice_period"}
        if field not in allowed:
            return Response(
                {
                    "success": False,
                    "error": {
                        "code": "VALIDATION_ERROR",
                        "message": f"field must be one of: {sorted(allowed)}",
                    },
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(q) < 2:
            return Response({"suggestions": []}, status=status.HTTP_200_OK)

        suggestions = selectors.get_candidate_suggestions(
            user=request.user,
            field=field,
            q=q,
            limit=limit,
        )
        return Response({"suggestions": suggestions}, status=status.HTTP_200_OK)
