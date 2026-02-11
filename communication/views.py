from rest_framework import viewsets, mixins, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.permissions import AllowAny
from drf_spectacular.utils import extend_schema, extend_schema_view
from communication.models import EmailLog, LinkedInRawData
from communication.services import MicrosoftGraphService
from communication import api_descriptions
from rest_framework.viewsets import ModelViewSet
from communication.serializers import (
    LinkedInRawDataListSerializer,
    LinkedInRawDataWriteSerializer,
    LinkedInRawDataDetailSerializer,
    EmailLogSerializer,
)
from core import custom_pagination, mixins as core_mixins



@extend_schema_view(**api_descriptions.EMAIL_LOG_VIEWSET_SCHEMA)
class EmailLogViewSet(core_mixins.PublicAPIMixin, mixins.ListModelMixin,      # GET (List)
                      mixins.RetrieveModelMixin,  # GET (Detail)
                      mixins.CreateModelMixin,    # POST (Create)
                      mixins.UpdateModelMixin,    # PATCH/PUT (Update)
                      mixins.DestroyModelMixin,   # DELETE (Delete) <--- ADDED THIS
                      viewsets.GenericViewSet):   # Base Class
    
    """
    Full CRUD API for Email Logs.
    """
    queryset = EmailLog.objects.all().order_by('-sent_at')
    serializer_class = EmailLogSerializer
    pagination_class = custom_pagination.CustomPagination

    def get_permissions(self):
        """Allow any for now (as per your code), customize later if needed."""
        return [AllowAny()]

    # ... Your Sync Actions (Keep them exactly as they were) ...
    @action(detail=False, methods=['post'], url_path='inbox/sync')
    def sync(self, request):
        folder = request.data.get('folder') or request.query_params.get('folder') or 'Inbox'
        max_pages = request.data.get('max_pages') or request.query_params.get('max_pages')
        
        service = MicrosoftGraphService()
        try:
            count = service.fetch_and_save_emails(folder=folder, max_pages=max_pages)
            return Response({
                "status": "success",
                "message": f"Sync Complete. {count} new emails saved from {folder}.",
                "total_emails_in_db": EmailLog.objects.count()
            }, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({"status": "error", "message": str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['post'], url_path='sent/sync')
    def sync_sent(self, request):
        max_pages = request.data.get('max_pages') or request.query_params.get('max_pages')
        service = MicrosoftGraphService()
        try:
            count = service.fetch_and_save_emails(folder='SentItems', max_pages=max_pages)
            return Response({
                "status": "success",
                "message": f"SentItems sync complete. {count} new emails saved from SentItems.",
                "total_emails_in_db": EmailLog.objects.count()
            }, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({"status": "error", "message": str(e)}, status=status.HTTP_400_BAD_REQUEST)


@extend_schema_view(**api_descriptions.LINKEDIN_SCHEMA)
class LinkedInRawDataViewSet(core_mixins.PublicAPIMixin, ModelViewSet):
    queryset = LinkedInRawData.objects.all()
    pagination_class = custom_pagination.CustomPagination
    
    def get_serializer_class(self):
        if self.action == "list":
            return LinkedInRawDataListSerializer

        if self.action in ("create", "update", "partial_update"):
            return LinkedInRawDataWriteSerializer

        return LinkedInRawDataDetailSerializer
    