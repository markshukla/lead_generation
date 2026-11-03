"""
Job Views — thin ViewSet delegating to services.
"""

from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import status

from core import custom_pagination
from core.download_filenames import jd_filename
from core.file_stream import build_inline_file_response
from core.mixins import PermissionBaseViewSet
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
from apps.jobs.services.job_list_grouping import paginate_company_grouped_jobs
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
    }
    if for_list:
        kwargs.update(
            {
                "lead_id": q.get("lead_id") or None,
                "job_type": q.get("job_type") or None,
                "job_location": q.get("job_location") or None,
                "status": q.get("status") or None,
                "owner_id": q.get("owner_id") or None,
            }
        )
        show_archived, archived_only = job_selectors.parse_job_archive_query_params(
            show_archived=q.get(job_selectors.ARCHIVE_QUERY_SHOW_ARCHIVED),
            archived_only=q.get(job_selectors.ARCHIVE_QUERY_ARCHIVED_ONLY),
        )
        kwargs["show_archived"] = show_archived
        kwargs["archived_only"] = archived_only
        kwargs["deleted_only"] = job_selectors.parse_job_delete_query_params(
            deleted_only=q.get(job_selectors.DELETE_QUERY_DELETED_ONLY),
        )
    return kwargs


@extend_schema_view(
    list=extend_schema(**JobDescriptionViewSet_GET),
    create=extend_schema(**JobDescriptionViewSet_POST),
    retrieve=extend_schema(**JobDescriptionViewSet_id_GET),
    update=extend_schema(**JobDescriptionViewSet_id_PUT),
    partial_update=extend_schema(**JobDescriptionViewSet_id_PATCH),
    destroy=extend_schema(**JobDescriptionViewSet_id_DELETE),
)
class JobDescriptionViewSet(PermissionBaseViewSet):
    """CRUD for JobDescription. Scoped by user/company. Filters: lead_id, job_type, job_location, status."""

    queryset = JobDescription.objects.none()
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    filter_backends = [SearchFilter, OrderingFilter]
    pagination_class = custom_pagination.CustomPagination
    search_fields = SEARCH_FIELDS
    ordering_fields = ORDERING_FIELDS
    ordering = ["-created_at"]
    permission_basename = "job"
    permission_action_overrides = {
        "stats": "job.read",
        "location_options": "job.read",
        "parse_jd": "job.create",
        "parse_jd_text": "job.create",
        "best_match_counts": "job.read",
        "jd_file": "job.read",
        "archive": "job.archive",
        "restore": "job.archive",
        "restore_deleted": "job.archive",
        "remove_from_shortlist": "job.update",
    }

    def get_queryset(self):
        company_id = self.request.headers.get("X-Company-Id") or None
        if self.action == "list":
            kwargs = _job_query_kwargs(self.request, for_list=True)
            if kwargs.pop("deleted_only", False):
                kwargs.pop("show_archived", None)
                kwargs.pop("archived_only", None)
                qs = job_selectors.get_deleted_job_queryset_for_user(
                    user=self.request.user,
                    **{k: v for k, v in kwargs.items() if k != "deleted_only"},
                )
                return qs.defer(*job_selectors.JOB_LIST_DEFERRED_FIELDS)
            qs = job_selectors.get_job_queryset_for_user(
                user=self.request.user,
                **kwargs,
            )
            return qs.defer(*job_selectors.JOB_LIST_DEFERRED_FIELDS)
        if self.action == "restore_deleted":
            return job_selectors.get_deleted_job_queryset_for_user(
                user=self.request.user,
                company_id=company_id,
            )
        if self.action == "jd_file":
            return job_selectors.get_job_queryset_including_deleted_for_user(
                user=self.request.user,
                company_id=company_id,
            )
        return job_selectors.get_job_queryset_for_user(
            user=self.request.user,
            **_job_query_kwargs(self.request, for_list=False),
        )


    def list(self, request, *args, **kwargs):
        group_by = (request.query_params.get("list_group_by") or "").strip().lower()
        if group_by != "company":
            return super().list(request, *args, **kwargs)

        queryset = self.filter_queryset(self.get_queryset())
        paginator = self.pagination_class()
        paginator.request = request
        page_size = paginator.get_page_size(request)
        try:
            page_number = int(request.query_params.get(paginator.page_query_param, 1) or 1)
        except (TypeError, ValueError):
            page_number = 1
        page_number = max(1, page_number)

        total_companies, groups = paginate_company_grouped_jobs(
            queryset=queryset,
            page=page_number,
            page_size=page_size,
        )

        payload_groups = []
        for group in groups:
            payload_groups.append(
                {
                    "company_name": group["company_name"],
                    "job_count": group["job_count"],
                    "last_activity_at": group["last_activity_at"],
                    "jobs": JobDescriptionListSerializer(
                        group["jobs"],
                        many=True,
                        context=self.get_serializer_context(),
                    ).data,
                }
            )

        base_url = request.build_absolute_uri()

        def _page_url(page: int) -> str:
            from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

            parsed = urlparse(base_url)
            query = dict(parse_qsl(parsed.query, keep_blank_values=True))
            query[paginator.page_query_param] = str(page)
            return urlunparse(parsed._replace(query=urlencode(query)))

        has_next = page_number * page_size < total_companies
        has_previous = page_number > 1
        return Response(
            {
                "count": total_companies,
                "next": _page_url(page_number + 1) if has_next else None,
                "previous": _page_url(page_number - 1) if has_previous else None,
                "results": payload_groups,
            }
        )

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if self.action == "list":
            context["skip_private_file_presign"] = True
        return context

    def filter_queryset(self, queryset):
        if self.action in (
            "retrieve",
            "update",
            "partial_update",
            "destroy",
            "archive",
            "restore",
            "restore_deleted",
            "jd_file",
        ):
            return queryset
        if self.action == "list" and (
            (self.request.query_params.get("list_group_by") or "").strip().lower() == "company"
        ):
            for backend in self.filter_backends:
                if isinstance(backend, SearchFilter):
                    queryset = backend().filter_queryset(self.request, queryset, self)
            return queryset
        return super().filter_queryset(queryset)

    def get_serializer_class(self):
        if self.action in ("archive", "restore", "restore_deleted"):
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
        instance = job_services.create_job(validated_data=serializer.validated_data)
        serializer.instance = instance

    def perform_update(self, serializer):
        job_services.update_job(
            instance=serializer.instance,
            validated_data=serializer.validated_data,
        )
        serializer.instance.refresh_from_db()

    def perform_destroy(self, instance):
        job_services.delete_job(instance=instance, user=self.request.user)

    @extend_schema(tags=["Job Descriptions"], summary="Jobs dashboard stats")
    @action(detail=False, methods=["get"], url_path="stats")
    def stats(self, request):
        raw = (request.query_params.get("include_applicants") or "1").strip().lower()
        include_applicants = raw not in ("0", "false", "no")
        data = job_services.get_job_stats(
            user=request.user,
            company_id=request.headers.get("X-Company-Id"),
            include_applicants=include_applicants,
        )
        return Response({"success": True, "data": data})

    @extend_schema(
        tags=["Job Descriptions"],
        summary="Distinct job location filter options",
        description=(
            "Returns deduplicated job_location values for the Jobs list location filter. "
            "Honours the same list query params as GET /jobs/job-descriptions/ except "
            "job_location, page, and size."
        ),
    )
    @action(detail=False, methods=["get"], url_path="location-options")
    def location_options(self, request):
        kwargs = _job_query_kwargs(request, for_list=True)
        deleted_only = kwargs.pop("deleted_only", False)
        kwargs.pop("job_location", None)
        search = request.query_params.get("search") or None
        show_archived = kwargs.pop("show_archived", None)
        archived_only = kwargs.pop("archived_only", None)
        locations = job_selectors.get_job_location_filter_options(
            user=request.user,
            company_id=kwargs.get("company_id"),
            lead_id=kwargs.get("lead_id"),
            job_type=kwargs.get("job_type"),
            status=kwargs.get("status"),
            owner_id=kwargs.get("owner_id"),
            show_archived=show_archived,
            archived_only=archived_only,
            deleted_only=deleted_only,
            search=search,
        )
        return Response({"success": True, "data": {"locations": locations}})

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
            "Authenticated stream used by the shared browser preview pipeline for "
            "DOCX/TXT files. List/detail APIs still return build_private_file_url() "
            "presigned URLs for the approved S3 document architecture."
        ),
        responses={200: {"content": {"application/octet-stream": {}}}},
    )
    @action(detail=True, methods=["get"], url_path="jd-file")
    def jd_file(self, request, pk=None):
        job = self.get_object()
        title = job.client_job_designation or job.industry_designation or "Job"
        company = job.lead.company_name if job.lead_id else None
        return build_inline_file_response(
            job.jd_description,
            default_basename="job-description",
            download_basename=jd_filename(
                company,
                title,
                getattr(job.jd_description, "name", "") or "",
            ),
            empty_field_message="No job description file is attached.",
            missing_storage_message="Job description file no longer exists in storage.",
            log_context={
                "resource": "job_description",
                "resource_id": job.pk,
                "user_id": getattr(request.user, "pk", None),
            },
        )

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
        summary="Restore soft-deleted job",
        description=(
            "Return a soft-deleted job and its related pipeline rows to active lists. "
            "Distinct from ``restore`` which clears archive metadata on active jobs. "
            "JD files are preserved during soft delete and remain available after restore."
        ),
        responses={200: JobDescriptionDetailSerializer},
    )
    @action(detail=True, methods=["post"], url_path="restore-deleted")
    def restore_deleted(self, request, pk=None):
        job = self.get_object()
        job = job_services.restore_deleted_job(instance=job)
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
