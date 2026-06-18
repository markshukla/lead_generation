"""
Job Views — thin ViewSet delegating to services.
"""

import mimetypes
import os

from django.http import FileResponse, Http404
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import status

from core import custom_pagination
from core.mixins import SuccessResponseEnvelopeMixin
from core.s3_helper import inferred_response_content_type
from apps.jobs.models import JobDescription
from apps.jobs import selectors as job_selectors
from apps.jobs import services as job_services
from apps.candidates import services as candidate_services
from apps.jobs.permissions import assert_user_can_archive_jobs
from apps.jobs.serializers import (
    JobDescriptionListSerializer,
    JobDescriptionDetailSerializer,
    JobDescriptionCreateUpdateSerializer,
    BestMatchCountsSerializer,
    JobDescriptionParseUploadSerializer,
    JobDescriptionParseTextSerializer,
    RemoveFromShortlistSerializer,
)
from apps.jobs.api_descriptions import (
    SEARCH_FIELDS,
    ORDERING_FIELDS,
    JobDescriptionViewSet_GET,
    JobDescriptionViewSet_POST,
    JobDescriptionViewSet_id_GET,
    JobDescriptionViewSet_id_PUT,
    JobDescriptionViewSet_id_PATCH,
    JobDescriptionViewSet_id_DELETE,
)


def _job_query_kwargs(request, *, for_list: bool = False):
    q, h = request.query_params, request.headers
    kwargs = {
        "company_id": h.get("X-Company-Id") or None,
        "lead_id": q.get("lead_id") or None,
        "job_type": q.get("job_type") or None,
        "job_location": q.get("job_location") or None,
        "status": q.get("status") or None,
        "owner_id": q.get("owner_id") or None,
    }
    if for_list:
        show_archived, archived_only = job_selectors.parse_job_archive_query_params(
            show_archived=q.get(job_selectors.ARCHIVE_QUERY_SHOW_ARCHIVED),
            archived_only=q.get(job_selectors.ARCHIVE_QUERY_ARCHIVED_ONLY),
        )
        kwargs["show_archived"] = show_archived
        kwargs["archived_only"] = archived_only
    return kwargs


@extend_schema_view(
    list=extend_schema(**JobDescriptionViewSet_GET),
    create=extend_schema(**JobDescriptionViewSet_POST),
    retrieve=extend_schema(**JobDescriptionViewSet_id_GET),
    update=extend_schema(**JobDescriptionViewSet_id_PUT),
    partial_update=extend_schema(**JobDescriptionViewSet_id_PATCH),
    destroy=extend_schema(**JobDescriptionViewSet_id_DELETE),
)
class JobDescriptionViewSet(SuccessResponseEnvelopeMixin, viewsets.ModelViewSet):
    """CRUD for JobDescription. Scoped by user/company. Filters: lead_id, job_type, job_location, status."""

    queryset = JobDescription.objects.none()
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    filter_backends = [SearchFilter, OrderingFilter]
    pagination_class = custom_pagination.CustomPagination
    search_fields = SEARCH_FIELDS
    ordering_fields = ORDERING_FIELDS
    ordering = ["-created_at"]

    def get_queryset(self):
        for_list = self.action == "list"
        return job_selectors.get_job_queryset_for_user(
            user=self.request.user,
            **_job_query_kwargs(self.request, for_list=for_list),
        )

    def get_serializer_class(self):
        if self.action in ("archive", "restore"):
            return JobDescriptionDetailSerializer
        if self.action == "parse_jd":
            return JobDescriptionParseUploadSerializer
        if self.action == "parse_jd_text":
            return JobDescriptionParseTextSerializer
        if self.action == "list":
            return JobDescriptionListSerializer
        if self.action == "retrieve":
            return JobDescriptionDetailSerializer
        return JobDescriptionCreateUpdateSerializer

    def perform_create(self, serializer):
        instance = job_services.create_job(
            validated_data=serializer.validated_data,
            default_owner=self.request.user,
        )
        serializer.instance = instance

    def perform_update(self, serializer):
        job_services.update_job(
            instance=serializer.instance,
            validated_data=serializer.validated_data,
        )
        serializer.instance.refresh_from_db()

    @extend_schema(tags=["Job Descriptions"], summary="Jobs dashboard stats")
    @action(detail=False, methods=["get"], url_path="stats")
    def stats(self, request):
        data = job_services.get_job_stats(
            user=request.user, company_id=request.headers.get("X-Company-Id")
        )
        return Response({"success": True, "data": data})

    @extend_schema(
        tags=["Job Descriptions"],
        summary="Parse job description document",
        request=JobDescriptionParseUploadSerializer,
        responses={200: {"type": "object"}},
    )
    @action(detail=False, methods=["post"], url_path="parse-jd")
    def parse_jd(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = job_services.parse_job_description_upload(
            serializer.validated_data["jd_description"]
        )
        return Response(result, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Job Descriptions"],
        summary="Parse pasted job description text",
        request=JobDescriptionParseTextSerializer,
        responses={200: {"type": "object"}},
    )
    @action(detail=False, methods=["post"], url_path="parse-jd-text")
    def parse_jd_text(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = job_services.parse_job_description_text(serializer.validated_data["jd_text"])
        return Response(result, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Job Descriptions"],
        summary="Best candidate match counts",
        description=(
            "For each authorized job ID, counts candidates suggested by rule-based "
            "(title/designation + experience floor) scoring plus candidates explicitly linked "
            "via Candidate ↔ Job postings (manual / bulk import attribution). Matches the "
            "`best_match_job` dimension on GET /candidates/candidates/?best_match_job=…."
        ),
        request=BestMatchCountsSerializer,
        responses={200: {"type": "object"}},
    )
    @action(detail=False, methods=["post"], url_path="best-match-counts")
    def best_match_counts(self, request):
        serializer = BestMatchCountsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payload = job_services.best_match_counts(
            user=request.user,
            company_id=request.headers.get("X-Company-Id"),
            job_ids=list(serializer.validated_data["job_ids"]),
        )
        return Response(payload, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Job Descriptions"],
        summary="Stream job description file (inline preview)",
        description=(
            "Returns the stored JD with Content-Disposition: inline for iframe preview. "
            "Prefer this URL over direct storage links in the browser."
        ),
        responses={200: {"content": {"application/pdf": {}}}},
    )
    @action(detail=True, methods=["get"], url_path="jd-file")
    def jd_file(self, request, pk=None):
        job = self.get_object()
        field = job.jd_description
        if not field:
            raise Http404("No job description file on this job.")

        name = getattr(field, "name", "") or ""
        basename = os.path.basename(name) or "job-description"
        content_type = inferred_response_content_type(field)
        if not content_type:
            content_type, _ = mimetypes.guess_type(basename)
        content_type = content_type or "application/octet-stream"

        file_obj = field.open("rb")
        response = FileResponse(file_obj, content_type=content_type, as_attachment=False)
        response["Content-Disposition"] = f'inline; filename="{basename}"'
        return response

    @extend_schema(
        tags=["Job Descriptions"],
        summary="Archive job",
        description=(
            "Hide a job from default lists without deleting related candidates, "
            "interviews, or notes. Requires ``job.archive`` when ``X-Company-Id`` is set."
        ),
        responses={200: JobDescriptionDetailSerializer},
    )
    @action(detail=True, methods=["post"], url_path="archive")
    def archive(self, request, pk=None):
        assert_user_can_archive_jobs(
            user=request.user,
            company_id=request.headers.get("X-Company-Id"),
            company=getattr(request, "company", None),
        )
        job = self.get_object()
        job = job_services.archive_job(instance=job, user=request.user)
        serializer = JobDescriptionDetailSerializer(job, context={"request": request})
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Job Descriptions"],
        summary="Restore archived job",
        description=(
            "Return an archived job to default lists. Requires ``job.archive`` when "
            "``X-Company-Id`` is set."
        ),
        responses={200: JobDescriptionDetailSerializer},
    )
    @action(detail=True, methods=["post"], url_path="restore")
    def restore(self, request, pk=None):
        assert_user_can_archive_jobs(
            user=request.user,
            company_id=request.headers.get("X-Company-Id"),
            company=getattr(request, "company", None),
        )
        job = self.get_object()
        job = job_services.restore_job(instance=job)
        serializer = JobDescriptionDetailSerializer(job, context={"request": request})
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Job Descriptions"],
        summary="Remove candidate from job shortlist",
        description=(
            "Exclude a candidate from this job's Short Listed / best-match pool. "
            "Does not delete the candidate, notes, interviews, or activity history."
        ),
        request=RemoveFromShortlistSerializer,
        responses={200: {"type": "object"}},
    )
    @action(detail=True, methods=["post"], url_path="remove-from-shortlist")
    def remove_from_shortlist(self, request, pk=None):
        serializer = RemoveFromShortlistSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        job = self.get_object()
        try:
            payload = candidate_services.remove_candidate_from_job_shortlist(
                user=request.user,
                candidate_id=serializer.validated_data["candidate_id"],
                job=job,
                company_id=request.headers.get("X-Company-Id"),
            )
        except ValueError as exc:
            raise DRFValidationError({"candidate_id": str(exc)}) from exc
        return Response({"success": True, "data": payload}, status=status.HTTP_200_OK)
