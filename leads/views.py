from rest_framework import viewsets
from core.mixins import PublicAPIMixin
from .models import Lead
from .serializers import (
    LeadListSerializer,
    LeadDetailSerializer,
    LeadCreateUpdateSerializer,
)
from drf_spectacular.utils import extend_schema, extend_schema_view
from .api_descriptions import (
    LeadViewSet_GET,
    LeadViewSet_POST,
    LeadViewSet_id_GET,
    LeadViewSet_id_PUT,
    LeadViewSet_id_PATCH,
    LeadViewSet_id_DELETE
)

@extend_schema_view(
    list=extend_schema(**LeadViewSet_GET),
    create=extend_schema(**LeadViewSet_POST),
    retrieve=extend_schema(**LeadViewSet_id_GET),
    update=extend_schema(**LeadViewSet_id_PUT),
    partial_update=extend_schema(**LeadViewSet_id_PATCH),
    destroy=extend_schema(**LeadViewSet_id_DELETE),
)
class LeadViewSet(PublicAPIMixin, viewsets.ModelViewSet):
    queryset = Lead.objects.all()
    
    def get_queryset(self):
        user = self.request.user
        if user.is_authenticated:
            return Lead.objects.filter(owner=user)
        # return Lead.objects.none()  # add this line in production
        return Lead.objects.all()  # remove this line in production
    
    
    def get_serializer_class(self):
        if self.action == "list":
            return LeadListSerializer
        if self.action == "retrieve":
            return LeadDetailSerializer
        return LeadCreateUpdateSerializer

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)
