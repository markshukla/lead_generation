"""
Job Views — thin ViewSet delegating to services.
"""

from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import status

from core import custom_pagination
from core.mixins import SuccessResponseEnvelopeMixin
from apps.jobs.models import JobDescription
from apps.jobs import selectors as job_selectors
from apps.jobs import services as job_services
from apps.jobs.serializers import (
    JobDescriptionListSerializer,
    JobDescriptionDetailSerializer,
    JobDescriptionCreateUpdateSerializer,
    BestMatchCountsSerializer,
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


def _job_query_kwargs(request):
    q, h = request.query_params, request.headers
    return {
        "company_id": h.get("X-Company-Id") or None,
        "lead_id": q.get("lead_id") or None,
        "job_type": q.get("job_type") or None,
        "job_location": q.get("job_location") or None,
        "status": q.get("status") or None,
    }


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
        return job_selectors.get_job_queryset_for_user(
            user=self.request.user, **_job_query_kwargs(self.request)
        )

    def get_serializer_class(self):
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

    @extend_schema(tags=["Job Descriptions"], summary="Jobs dashboard stats")
    @action(detail=False, methods=["get"], url_path="stats")
    def stats(self, request):
        data = job_services.get_job_stats(
            user=request.user, company_id=request.headers.get("X-Company-Id")
        )
        return Response({"success": True, "data": data})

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
