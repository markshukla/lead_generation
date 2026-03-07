"""
Communication Views
===================
EmailLog + LinkedInRawData ViewSets with Outlook/Gmail sync actions.
"""

from rest_framework import viewsets, mixins, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.permissions import AllowAny, IsAuthenticated
from drf_spectacular.utils import extend_schema_view

from apps.email_sync.models import EmailLog, LinkedInRawData
from apps.email_sync.channels.outlook_channel import OutlookChannel
from apps.email_sync.channels.gmail_channel import GmailChannel
from apps.email_sync.serializers import (
    EmailLogSerializer,
    LinkedInRawDataListSerializer,
    LinkedInRawDataWriteSerializer,
    LinkedInRawDataDetailSerializer,
)
from apps.email_sync import api_descriptions
from core import custom_pagination, mixins as core_mixins
from core.enums import DirectionChoice


@extend_schema_view(**api_descriptions.EMAIL_LOG_VIEWSET_SCHEMA)
class EmailLogViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Full CRUD for EmailLog + Outlook/Gmail sync actions."""

    queryset         = EmailLog.objects.all().order_by("-sent_at")
    serializer_class = EmailLogSerializer
    pagination_class = custom_pagination.CustomPagination

    def get_permissions(self):
        if self.action in ["sync_gmail_inbox", "sync_gmail_sent", "sync_outlook_inbox", "sync_outlook_sent"]:
            return [IsAuthenticated()]
        return [AllowAny()]

    # ── Outlook ──────────────────────────────────────────────────────────────

    @action(detail=False, methods=["post"], url_path="outlook/inbox/sync")
    def sync_outlook_inbox(self, request):
        folder    = request.data.get("folder") or request.query_params.get("folder") or "Inbox"
        max_pages = request.data.get("max_pages") or request.query_params.get("max_pages")
        try:
            count = OutlookChannel(user=request.user, direction=DirectionChoice.INBOUND).run_sync(folder=folder, max_pages=max_pages)
            return Response({"status": "success", "message": f"Outlook Inbox sync complete. {count} new emails saved.",
                             "total_emails_in_db": EmailLog.objects.count()})
        except Exception as exc:
            return Response({"status": "error", "message": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=["post"], url_path="outlook/sent/sync")
    def sync_outlook_sent(self, request):
        max_pages = request.data.get("max_pages") or request.query_params.get("max_pages")
        try:
            count = OutlookChannel(user=request.user, direction=DirectionChoice.OUTBOUND).run_sync(folder="SentItems", max_pages=max_pages)
            return Response({"status": "success", "message": f"Outlook SentItems sync complete. {count} new emails saved.",
                             "total_emails_in_db": EmailLog.objects.count()})
        except Exception as exc:
            return Response({"status": "error", "message": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    # ── Gmail ─────────────────────────────────────────────────────────────────

    @action(detail=False, methods=["post"], url_path="gmail/inbox/sync")
    def sync_gmail_inbox(self, request):
        max_pages = request.data.get("max_pages") or request.query_params.get("max_pages")
        try:
            count = GmailChannel(user=request.user, direction=DirectionChoice.INBOUND).run_sync(
                label_ids=["INBOX"], max_pages=max_pages
            )
            return Response({"status": "success", "message": f"Gmail Inbox sync complete. Saved {count} new emails."})
        except ValueError as exc:
            return Response({"status": "error", "message": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as exc:
            return Response({"status": "error", "message": str(exc)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    @action(detail=False, methods=["post"], url_path="gmail/sent/sync")
    def sync_gmail_sent(self, request):
        max_pages = request.data.get("max_pages") or request.query_params.get("max_pages")
        try:
            count = GmailChannel(user=request.user, direction=DirectionChoice.OUTBOUND).run_sync(
                label_ids=["SENT"], max_pages=max_pages
            )
            return Response({"status": "success", "message": f"Gmail Sent sync complete. Saved {count} new emails."})
        except ValueError as exc:
            return Response({"status": "error", "message": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as exc:
            return Response({"status": "error", "message": str(exc)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@extend_schema_view(**api_descriptions.LINKEDIN_SCHEMA)
class LinkedInRawDataViewSet(core_mixins.PublicAPIMixin, viewsets.ModelViewSet):
    queryset         = LinkedInRawData.objects.all()
    pagination_class = custom_pagination.CustomPagination

    def get_serializer_class(self):
        if self.action == "list":
            return LinkedInRawDataListSerializer
        if self.action in ("create", "update", "partial_update"):
            return LinkedInRawDataWriteSerializer
        return LinkedInRawDataDetailSerializer
