"""
Communication Views
===================
EmailLog + LinkedInRawData ViewSets with Outlook/Gmail sync actions.
"""

from rest_framework import viewsets, mixins, status
from rest_framework.decorators import action
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema_view

from apps.email_sync.models import EmailLog, LinkedInRawData
from apps.email_sync import selectors as email_selectors
from apps.email_sync.channels.outlook_channel import OutlookChannel
from apps.email_sync.channels.gmail_channel import GmailChannel
from apps.email_sync.serializers import (
    EmailLogSerializer,
    LinkedInRawDataListSerializer,
    LinkedInRawDataWriteSerializer,
    LinkedInRawDataDetailSerializer,
)
from apps.email_sync import api_descriptions
from core import custom_pagination
from core.enums import DirectionChoice
from core.mixins import SuccessResponseEnvelopeMixin


@extend_schema_view(**api_descriptions.EMAIL_LOG_VIEWSET_SCHEMA)
class EmailLogViewSet(
    SuccessResponseEnvelopeMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Full CRUD for EmailLog + Outlook/Gmail sync actions."""

    serializer_class = EmailLogSerializer
    pagination_class = custom_pagination.CustomPagination

    def get_queryset(self):
        return email_selectors.get_email_log_queryset(user=self.request.user)

    # ── Shared sync helper ────────────────────────────────────────────────────

    def _run_sync(self, request, channel_cls, direction, success_msg, **sync_kwargs):
        """Shared logic for all sync actions — eliminates duplicate try/except/Response."""
        max_pages = request.data.get("max_pages") or request.query_params.get("max_pages")
        try:
            count = channel_cls(user=request.user, direction=direction).run_sync(
                max_pages=max_pages, **sync_kwargs
            )
            return Response({"success": True, "data": {"message": success_msg.format(count=count), "count": count}})
        except ValueError as exc:
            return Response({"success": False, "error": {"code": "VALIDATION_ERROR", "message": str(exc)}}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as exc:
            return Response({"success": False, "error": {"code": "SERVER_ERROR", "message": str(exc)}}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    # ── Outlook ──────────────────────────────────────────────────────────────

    @action(detail=False, methods=["post"], url_path="outlook/inbox/sync")
    def sync_outlook_inbox(self, request):
        folder = request.data.get("folder") or request.query_params.get("folder") or "Inbox"
        return self._run_sync(
            request, OutlookChannel, DirectionChoice.INBOUND,
            "Outlook Inbox sync complete. {count} new emails saved.",
            folder=folder,
        )

    @action(detail=False, methods=["post"], url_path="outlook/sent/sync")
    def sync_outlook_sent(self, request):
        return self._run_sync(
            request, OutlookChannel, DirectionChoice.OUTBOUND,
            "Outlook SentItems sync complete. {count} new emails saved.",
            folder="SentItems",
        )

    # ── Gmail ─────────────────────────────────────────────────────────────────

    @action(detail=False, methods=["post"], url_path="gmail/inbox/sync")
    def sync_gmail_inbox(self, request):
        return self._run_sync(
            request, GmailChannel, DirectionChoice.INBOUND,
            "Gmail Inbox sync complete. Saved {count} new emails.",
            label_ids=["INBOX"],
        )

    @action(detail=False, methods=["post"], url_path="gmail/sent/sync")
    def sync_gmail_sent(self, request):
        return self._run_sync(
            request, GmailChannel, DirectionChoice.OUTBOUND,
            "Gmail Sent sync complete. Saved {count} new emails.",
            label_ids=["SENT"],
        )


@extend_schema_view(**api_descriptions.LINKEDIN_SCHEMA)
class LinkedInRawDataViewSet(SuccessResponseEnvelopeMixin, viewsets.ModelViewSet):
    """LinkedIn raw data CRUD — requires authentication (global default)."""

    queryset         = LinkedInRawData.objects.none()
    pagination_class = custom_pagination.CustomPagination

    def get_queryset(self):
        return email_selectors.get_linkedin_raw_data_queryset(user=self.request.user)

    def get_serializer_class(self):
        if self.action == "list":
            return LinkedInRawDataListSerializer
        if self.action in ("create", "update", "partial_update"):
            return LinkedInRawDataWriteSerializer
        return LinkedInRawDataDetailSerializer
