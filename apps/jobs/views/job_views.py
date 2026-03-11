"""
Job Views
=========
Requires authentication — job descriptions are sensitive business data.
PublicAPIMixin should only be used for explicitly public endpoints.
"""

from rest_framework import viewsets
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.filters import SearchFilter, OrderingFilter
from drf_spectacular.utils import extend_schema, extend_schema_view

from apps.jobs.models import JobDescription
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
    Requires authentication — scoped to jobs linked to the user's own leads.

    Query filters:
      ?lead_id=<id>  → filter by lead
      ?search=<term> → search by designation or location
      ?ordering=<field> → e.g. -created_at, salary_min
    """

    queryset           = JobDescription.objects.all()
    parser_classes     = [MultiPartParser, FormParser]
    filter_backends    = [SearchFilter, OrderingFilter]
    search_fields      = [
        "client_job_designation",
        "market_job_designation",
        "job_location",
        "lead__company_name",
    ]
    ordering_fields    = ["created_at", "salary_min", "salary_max", "experience_min"]
    ordering           = ["-created_at"]

    def get_queryset(self):
        qs = (
            JobDescription.objects
            .select_related("lead", "lead__owner")
            .filter(lead__owner=self.request.user)   # scoped to authenticated user's own leads
            .order_by("-created_at")
        )
        lead_id = self.request.query_params.get("lead_id")
        if lead_id:
            qs = qs.filter(lead_id=lead_id)
        return qs

    def get_serializer_class(self):
        if self.action == "list":
            return JobDescriptionListSerializer
        if self.action == "retrieve":
            return JobDescriptionDetailSerializer
        return JobDescriptionCreateUpdateSerializer
