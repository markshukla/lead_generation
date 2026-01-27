from rest_framework import viewsets
from rest_framework.permissions import IsAuthenticated
from drf_spectacular.utils import extend_schema, extend_schema_view
from core.mixins import PublicAPIMixin
from .models import Candidate
from .serializers import CandidateListSerializer, CandidateDetailSerializer
from  candidates.api_descriptions  import CandidateAPIView_GET, CandidateAPIView_RETRIEVE, CandidateAPIView_POST, CandidateAPIView_PUT, CandidateAPIView_PATCH

@extend_schema_view(
    list=extend_schema(**CandidateAPIView_GET),
    retrieve=extend_schema(**CandidateAPIView_RETRIEVE),
    create=extend_schema(**CandidateAPIView_POST),
    update=extend_schema(**CandidateAPIView_PUT),
    partial_update=extend_schema(**CandidateAPIView_PATCH),
    destroy=extend_schema(tags=["Candidates"]), 
)
class CandidateViewSet(PublicAPIMixin, viewsets.ModelViewSet):
    queryset = Candidate.objects.all()
   
    def get_serializer_class(self):
        if self.action == 'list':
            return CandidateListSerializer
        return CandidateDetailSerializer

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)
