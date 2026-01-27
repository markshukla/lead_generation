# jobs/views.py
from rest_framework import viewsets
from rest_framework.parsers import MultiPartParser, FormParser
from drf_spectacular.utils import extend_schema, extend_schema_view

from core.mixins import PublicAPIMixin
from .models import JobDescription
from .serializers import (
    JobDescriptionListSerializer,
    JobDescriptionDetailSerializer,
    JobDescriptionCreateUpdateSerializer,
)
from jobs.api_descriptions import (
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
class JobDescriptionViewSet(PublicAPIMixin, viewsets.ModelViewSet):
    queryset = JobDescription.objects.all()
    parser_classes = [MultiPartParser, FormParser]

    def get_serializer_class(self):
        if self.action == "list":
            return JobDescriptionListSerializer
        if self.action == "retrieve":
            return JobDescriptionDetailSerializer
        return JobDescriptionCreateUpdateSerializer
