"""
Job Views
=========
Requires authentication — job descriptions are sensitive business data.
PublicAPIMixin should only be used for explicitly public endpoints.
"""

from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.filters import SearchFilter, OrderingFilter
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema, extend_schema_view

from core import custom_pagination
from apps.jobs.models import JobDescription
from apps.jobs import services as job_services
from apps.jobs.serializers import (
    JobDescriptionListSerializer,
    JobDescriptionDetailSerializer,
    JobDescriptionCreateUpdateSerializer,
)
from apps.jobs.api_descriptions import (
    JobDescriptionViewSet_GET,
    JobDescriptionViewSet_POST,
    JobDescriptionViewSet_id_GET,
    JobDescriptionViewSet_id_PUT,
    JobDescriptionViewSet_id_PATCH,
    JobDescriptionViewSet_id_DELETE,
)


@extend_schema_view(
    list=extend_schema(**JobDescriptionViewSet_GET),
    create=extend_schema(**JobDescriptionViewSet_POST),
    retrieve=extend_schema(**JobDescriptionViewSet_id_GET),
    update=extend_schema(**JobDescriptionViewSet_id_PUT),
    partial_update=extend_schema(**JobDescriptionViewSet_id_PATCH),
    destroy=extend_schema(**JobDescriptionViewSet_id_DELETE),
)
class JobDescriptionViewSet(viewsets.ModelViewSet):
    """
    CRUD ViewSet for JobDescription.
    Requires authentication. Jobs are scoped to:
    - User's own leads (always)
    - When X-Company-Id present: also leads owned by users in that company

    Query filters:
      ?lead_id=<id>  → filter by lead
      ?search=<term> → search by designation or location
      ?ordering=<field> → e.g. -created_at, salary_min
    """

    queryset            = JobDescription.objects.all()
    parser_classes      = [MultiPartParser, FormParser]
    filter_backends     = [SearchFilter, OrderingFilter]
    pagination_class    = custom_pagination.CustomPagination
    search_fields      = [
        "client_job_designation",
        "market_job_designation",
        "job_location",
        "lead__company_name",
    ]
    ordering_fields    = ["created_at", "salary_min", "salary_max", "experience_min"]
    ordering           = ["-created_at"]

    def get_queryset(self):
        return job_services.get_job_queryset_for_user(
            user=self.request.user,
            company_id=self.request.headers.get("X-Company-Id"),
            lead_id=self.request.query_params.get("lead_id"),
        )

    def get_serializer_class(self):
        if self.action == "list":
            return JobDescriptionListSerializer
        if self.action == "retrieve":
            return JobDescriptionDetailSerializer
        return JobDescriptionCreateUpdateSerializer

    @extend_schema(
        tags=["Job Descriptions"],
        summary="Jobs dashboard stats",
        description="Returns aggregate counts for the Jobs Management dashboard.",
    )
    @action(detail=False, methods=["get"], url_path="stats")
    def stats(self, request):
        """
        GET /jobs/job-descriptions/stats/
        Returns aggregate counts for the Jobs Management dashboard.
        """
        data = job_services.get_job_stats(
            user=request.user,
            company_id=request.headers.get("X-Company-Id"),
        )
        return Response({"success": True, "data": data})
