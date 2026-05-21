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

from django.db import transaction
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.filters import OrderingFilter
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError as DRFValidationError
from drf_spectacular.utils import extend_schema, extend_schema_view

from apps.candidates import selectors
from apps.candidates.services import candidate_service, resume_service
from apps.candidates.best_job_match_union import combined_best_match_queryset
from apps.jobs import selectors as job_selectors
from apps.candidates.api_descriptions import (
    CandidateAPIView_GET,
    CandidateAPIView_RETRIEVE,
    CandidateAPIView_POST,
    CandidateAPIView_PUT,
    CandidateAPIView_PATCH,
    CandidateAPIView_DELETE,
    CandidateAPIView_PARSE_RESUME,
    CandidateAPIView_BULK_PARSE_RESUME,
    CandidateAPIView_RESUME_BULK_UPLOAD,
    CandidateAPIView_BEST_MATCH,
)
from apps.candidates.choices import CandidateStatus
from apps.candidates.models import Candidate
from apps.candidates.serializers import (
    BulkResumeParseUploadSerializer,
    CandidateCreateUpdateSerializer,
    CandidateDetailSerializer,
    CandidateListSerializer,
    ResumeBulkUploadSerializer,
    ResumeParseUploadSerializer,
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
    ordering_fields    = ["created_at", "full_name", "status", "years_of_experience", "expected_ctc"]
    ordering           = ["-created_at"]

    def get_queryset(self):
        return selectors.get_candidate_list_queryset(user=self.request.user)

    def filter_queryset(self, queryset):
        qs = super().filter_queryset(queryset)
        if self.action not in ("list", "export"):
            return qs

        qp = self.request.query_params
        best_match_job_raw = qp.get("best_match_job")
        if best_match_job_raw not in (None, ""):
            try:
                jid = int(str(best_match_job_raw).strip())
            except (TypeError, ValueError):
                return queryset.none()

            company_id = self.request.headers.get("X-Company-Id")
            job = (
                job_selectors.get_job_queryset_for_user(user=self.request.user, company_id=company_id)
                .filter(pk=jid)
                .first()
            )
            if not job:
                return queryset.none()

            merged_qp = qp.copy()
            return combined_best_match_queryset(
                qs,
                job,
                query_params_after_ordering=merged_qp,
            )

        qp_list = qp.copy()
        qp_list.pop("designation_fuzzy", None)
        return selectors.apply_candidate_filters(qs, qp_list)

    def get_serializer_class(self):
        if self.action == "list":
            return CandidateListSerializer
        if self.action == "parse_resume":
            return ResumeParseUploadSerializer
        if self.action == "bulk_parse_resumes":
            return BulkResumeParseUploadSerializer
        if self.action in ("create", "update", "partial_update"):
            return CandidateCreateUpdateSerializer
        return CandidateDetailSerializer

    # ------------------------------------------------------------------
    # Write overrides — delegate to service layer
    # ------------------------------------------------------------------

    def perform_create(self, serializer):
        with transaction.atomic():
            payload = dict(serializer.validated_data)
            jd_id = payload.pop("job_description_id", None)
            link_src = candidate_service.infer_job_link_source_for_write(
                bulk_import_state=payload.get("bulk_import_state"),
            )
            serializer.instance = candidate_service.create_candidate(
                validated_data=payload,
                owner=self.request.user,
            )
            if jd_id is not None:
                link = candidate_service.link_candidate_to_job_description(
                    user=self.request.user,
                    candidate=serializer.instance,
                    job_description_id=jd_id,
                    company_id=self.request.headers.get("X-Company-Id"),
                    link_source=link_src,
                )
                if not link:
                    raise DRFValidationError(
                        {"job_description_id": "Unable to link job (not found or not accessible)."}
                    )

    def perform_update(self, serializer):
        with transaction.atomic():
            payload = dict(serializer.validated_data)
            jd_id = payload.pop("job_description_id", None)
            inst = serializer.instance
            bulk_state = payload.get("bulk_import_state")
            if bulk_state is None:
                bulk_state = getattr(inst, "bulk_import_state", None)
            link_src = candidate_service.infer_job_link_source_for_write(bulk_import_state=bulk_state)
            serializer.instance = candidate_service.update_candidate(
                instance=inst,
                validated_data=payload,
            )
            if jd_id is not None:
                link = candidate_service.link_candidate_to_job_description(
                    user=self.request.user,
                    candidate=serializer.instance,
                    job_description_id=jd_id,
                    company_id=self.request.headers.get("X-Company-Id"),
                    link_source=link_src,
                )
                if not link:
                    raise DRFValidationError(
                        {"job_description_id": "Unable to link job (not found or not accessible)."}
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

        candidate_service.update_candidate_status(instance=candidate, new_status=new_status)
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
        return candidate_service.export_candidates_csv(qs)

    @extend_schema(**CandidateAPIView_BEST_MATCH)
    @action(detail=False, methods=["get"], url_path="best-match")
    def best_match(self, request):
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

    @extend_schema(**CandidateAPIView_PARSE_RESUME)
    @action(detail=False, methods=["post"], url_path="parse-resume")
    def parse_resume(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = resume_service.parse_resume_upload(serializer.validated_data["resume"])
        except resume_service.ResumeParseError as exc:
            raise DRFValidationError({"resume": str(exc)}) from exc
        except Exception as exc:
            logger.exception(
                "parse_resume_unexpected_error request_id=%s",
                getattr(request, "request_id", "-"),
            )
            raise DRFValidationError({
                "resume": (
                    "We could not parse this resume. Try another file or fill the form manually."
                ),
            }) from exc
        return Response(result, status=status.HTTP_200_OK)

    @extend_schema(**CandidateAPIView_BULK_PARSE_RESUME)
    @action(detail=False, methods=["post"], url_path="bulk-parse-resume")
    def bulk_parse_resumes(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        results = resume_service.parse_resumes_bulk(serializer.validated_data["resumes"])
        return Response({"results": results}, status=status.HTTP_200_OK)

    @extend_schema(**CandidateAPIView_RESUME_BULK_UPLOAD)
    @action(detail=False, methods=["post"], url_path="resume-bulk-upload")
    def resume_bulk_upload(self, request):
        ser = ResumeBulkUploadSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        ids = ser.validated_data.get("candidate_ids") or []
        n = candidate_service.resume_bulk_upload_drafts(
            user=request.user,
            candidate_ids=ids,
        )
        return Response({"updated": n}, status=status.HTTP_200_OK)
