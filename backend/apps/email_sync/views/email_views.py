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
from apps.email_sync.config import EmailProviderFactory, email_not_configured_response
from apps.email_sync.channels.gmail_channel import GmailChannel
from apps.email_sync.services.sync_result import SyncResult
from apps.email_sync.serializers import (
    EmailLogSerializer,
    LinkedInRawDataListSerializer,
    LinkedInRawDataWriteSerializer,
    LinkedInRawDataDetailSerializer,
)
from apps.email_sync import api_descriptions
from core import custom_pagination
from apps.email_sync.utils.email_identity import get_outlook_inbox_folder, get_outlook_sent_folder
from apps.email_sync.utils.sync_options import (
    get_outlook_max_pages_per_sync,
    get_outlook_sync_mode,
    normalize_outlook_folder,
)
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

    def _run_outlook_sync(self, request, direction, folder: str):
        """Outlook delta sync — mode/page limits from .env only (see sync_options)."""
        if not EmailProviderFactory.is_available():
            return email_not_configured_response(missing_settings=EmailProviderFactory.missing_settings())

        mode, mode_error = get_outlook_sync_mode()
        if mode_error:
            return Response(
                {
                    "success": False,
                    "error": {"code": "CONFIG_ERROR", "message": mode_error},
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        try:
            result = OutlookChannel(user=request.user, direction=direction).run_sync(
                mode=mode,
                folder=folder,
                max_pages=get_outlook_max_pages_per_sync(),
            )
            if isinstance(result, SyncResult):
                return Response({"success": True, "data": result.to_dict()})
            return Response(
                {
                    "success": True,
                    "data": {"message": "Sync complete.", "count": int(result or 0)},
                }
            )
        except ValueError as exc:
            return Response(
                {"success": False, "error": {"code": "VALIDATION_ERROR", "message": str(exc)}},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except Exception as exc:
            return Response(
                {"success": False, "error": {"code": "SERVER_ERROR", "message": str(exc)}},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

    @action(detail=False, methods=["post"], url_path="outlook/inbox/sync")
    def sync_outlook_inbox(self, request):
        folder, folder_error = normalize_outlook_folder(
            get_outlook_inbox_folder(),
            default_folder=get_outlook_inbox_folder(),
        )
        if folder_error:
            return Response(
                {
                    "success": False,
                    "error": {"code": "CONFIG_ERROR", "message": folder_error},
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return self._run_outlook_sync(request, DirectionChoice.INBOUND, folder=folder)

    @action(detail=False, methods=["post"], url_path="outlook/sent/sync")
    def sync_outlook_sent(self, request):
        folder, folder_error = normalize_outlook_folder(
            get_outlook_sent_folder(),
            default_folder=get_outlook_sent_folder(),
        )
        if folder_error:
            return Response(
                {
                    "success": False,
                    "error": {"code": "CONFIG_ERROR", "message": folder_error},
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return self._run_outlook_sync(request, DirectionChoice.OUTBOUND, folder=folder)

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
