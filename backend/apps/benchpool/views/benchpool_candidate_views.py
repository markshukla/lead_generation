"""
Bench Pool Candidate Views
==========================
CRUD and resume endpoints for the independent bench pool module.
"""

from __future__ import annotations

from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.filters import OrderingFilter
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema, extend_schema_view

from apps.benchpool import selectors as benchpool_selectors
from apps.benchpool import services as benchpool_services
from apps.benchpool.api_descriptions import (
    BenchPoolAPIView_DELETE,
    BenchPoolAPIView_GET,
    BenchPoolAPIView_PATCH,
    BenchPoolAPIView_POST,
    BenchPoolAPIView_PUT,
    BenchPoolAPIView_RETRIEVE,
)
from apps.benchpool.models import BenchPoolCandidate
from apps.benchpool.serializers import (
    BenchPoolCandidateCreateUpdateSerializer,
    BenchPoolCandidateDetailSerializer,
    BenchPoolCandidateListSerializer,
    BenchPoolResumeDownloadSerializer,
)
from core.download_filenames import resume_filename
from core.file_bundle import build_zip_file_response
from core.file_stream import build_inline_file_response
from core.mixins import SuccessResponseEnvelopeMixin


@extend_schema_view(
    list=extend_schema(**BenchPoolAPIView_GET),
    retrieve=extend_schema(**BenchPoolAPIView_RETRIEVE),
    create=extend_schema(**BenchPoolAPIView_POST),
    update=extend_schema(**BenchPoolAPIView_PUT),
    partial_update=extend_schema(**BenchPoolAPIView_PATCH),
    destroy=extend_schema(**BenchPoolAPIView_DELETE),
)
class BenchPoolCandidateViewSet(SuccessResponseEnvelopeMixin, viewsets.ModelViewSet):
    queryset = BenchPoolCandidate.objects.none()
    filter_backends = [OrderingFilter]
    ordering_fields = [
        "created_at",
        "updated_at",
        "full_name",
        "primary_email",
        "status",
        "years_of_experience",
        "expected_joining",
    ]
    ordering = ["-created_at"]

    def get_queryset(self):
        qs = benchpool_selectors.get_benchpool_candidate_queryset(user=self.request.user)
        return benchpool_selectors.apply_benchpool_filters(qs, self.request.query_params)

    def get_serializer_class(self):
        if self.action == "list":
            return BenchPoolCandidateListSerializer
        if self.action in ("create", "update", "partial_update"):
            return BenchPoolCandidateCreateUpdateSerializer
        if self.action == "download_resumes":
            return BenchPoolResumeDownloadSerializer
        return BenchPoolCandidateDetailSerializer

    def perform_create(self, serializer):
        serializer.instance = benchpool_services.create_benchpool_candidate(
            validated_data=serializer.validated_data,
            owner=self.request.user,
        )

    def perform_update(self, serializer):
        benchpool_services.update_benchpool_candidate(
            instance=serializer.instance,
            validated_data=serializer.validated_data,
        )

    def perform_destroy(self, instance):
        benchpool_services.delete_benchpool_candidate(instance)

    @extend_schema(
        tags=["Bench Pool"],
        summary="Stream resume file (inline preview)",
        description=(
            "Authenticated inline stream for DOCX/TXT preview pipelines. "
            "List/detail APIs return presigned URLs via build_private_file_url()."
        ),
        responses={200: {"content": {"application/octet-stream": {}}}},
    )
    @action(detail=True, methods=["get"], url_path="resume-file")
    def resume_file(self, request, pk=None):
        instance = self.get_object()
        label = instance.full_name or instance.primary_email or f"Candidate_{instance.pk}"
        return build_inline_file_response(
            instance.resume,
            default_basename="resume",
            download_basename=resume_filename(label, getattr(instance.resume, "name", "") or ""),
            empty_field_message="No resume file on this bench pool candidate.",
            missing_storage_message="Resume file no longer exists in storage.",
            log_context={
                "resource": "benchpool_candidate",
                "resource_id": instance.pk,
                "user_id": getattr(request.user, "pk", None),
            },
        )

    @extend_schema(
        tags=["Bench Pool"],
        summary="Download selected resumes as ZIP",
        request=BenchPoolResumeDownloadSerializer,
        responses={200: {"content": {"application/zip": {}}}},
    )
    @action(detail=False, methods=["post"], url_path="resumes/download")
    def download_resumes(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        candidate_ids = serializer.validated_data["candidate_ids"]

        visible = list(
            benchpool_selectors.apply_user_visibility(BenchPoolCandidate.objects.all(), request.user)
            .filter(pk__in=candidate_ids)
            .only("id", "full_name", "primary_email", "resume")
        )
        by_id = {row.pk: row for row in visible}
        ordered = [by_id[cid] for cid in candidate_ids if cid in by_id]

        if len(ordered) != len(candidate_ids):
            return Response(
                {"candidate_ids": "One or more selected bench pool candidates are not available."},
                status=status.HTTP_403_FORBIDDEN,
            )

        try:
            return build_zip_file_response(
                records=ordered,
                get_file_field=lambda row: row.resume,
                get_source_label=lambda row: row.full_name or row.primary_email or f"BenchPool_{row.pk}",
                zip_filename="BenchPool_Resumes.zip",
                missing_header="The following selected bench pool candidates had no downloadable resume:",
                empty_error_message="No selected bench pool candidates have downloadable resumes.",
            )
        except ValueError as exc:
            raise DRFValidationError({"candidate_ids": str(exc)}) from exc

    @extend_schema(
        tags=["Bench Pool"],
        summary="Remove resume file",
        responses={200: BenchPoolCandidateDetailSerializer},
    )
    @action(detail=True, methods=["delete"], url_path="resume")
    def delete_resume(self, request, pk=None):
        instance = self.get_object()
        benchpool_services.clear_benchpool_resume(instance)
        instance.refresh_from_db()
        serializer = BenchPoolCandidateDetailSerializer(instance, context={"request": request})
        return Response(serializer.data, status=status.HTTP_200_OK)
