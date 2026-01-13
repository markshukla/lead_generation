from rest_framework import viewsets, mixins, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.permissions import AllowAny
from .models import EmailLog
from .serializers import EmailLogSerializer
from .services import MicrosoftGraphService


class EmailLogViewSet(mixins.ListModelMixin,    # Allows GET (List)
                      mixins.RetrieveModelMixin, # Allows GET (Single ID)
                      mixins.CreateModelMixin,   # Allows POST (Create)
                      mixins.UpdateModelMixin,   # Allows PATCH/PUT (Update)
                      viewsets.GenericViewSet):  # Base class
    
    """
    API to View and Create Emails (No Update/Delete).
    """
    queryset = EmailLog.objects.all().order_by('-sent_at')
    serializer_class = EmailLogSerializer
    permission_classes = [AllowAny]

    def get_permissions(self):
        return [AllowAny()]
        """Per-action permissions: only admins may sync; updates require authentication."""
        # if self.action == 'sync':
        #     from rest_framework.permissions import IsAdminUser
        #     return [IsAdminUser()]
        # if self.action in ('update', 'partial_update'):
        #     from rest_framework.permissions import IsAuthenticated
        #     return [IsAuthenticated()]
        # return super().get_permissions()

    # ... (Keep your sync action here) ...
    @action(detail=False, methods=['post'], url_path='inbox/sync')
    def sync(self, request):
        """Sync emails from Microsoft Graph API into EmailLog."""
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
            # Avoid leaking internal stack traces to clients
            return Response({"status": "error", "message": "Sync failed. Check server logs for details."}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['post'], url_path='sent/sync')
    def sync_sent(self, request):
        """Convenience endpoint to sync Sent Items explicitly."""
        max_pages = request.data.get('max_pages') or request.query_params.get('max_pages')
        service = MicrosoftGraphService()
        try:
            count = service.fetch_and_save_emails(folder='SentItems', max_pages=max_pages)
            return Response({
                "status": "success",
                "message": f"SentItems sync complete. {count} new emails saved from SentItems.",
                "total_emails_in_db": EmailLog.objects.count()
            }, status=status.HTTP_200_OK)
        except Exception:
            return Response({"status": "error", "message": "SentItems sync failed. Check server logs for details."}, status=status.HTTP_400_BAD_REQUEST)






