"""
Notification Views
==================
"""

from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.notifications.serializers import (
    NotificationListSerializer,
    NotificationBulkActionSerializer,
)
from apps.notifications.models import Notification
from apps.notifications.services.helpers import (
    get_user_notifications,
    mark_all_as_read,
    mark_selected_as_read,
    unread_count,
)
from core.mixins import SuccessResponseEnvelopeMixin

class NotificationViewSet(SuccessResponseEnvelopeMixin, viewsets.ReadOnlyModelViewSet):
    """
    Read-only notifications API.

    GET  /notifications/              → list
    GET  /notifications/{id}/         → retrieve
    POST /notifications/mark-read/    → bulk mark read
    GET  /notifications/unread-count/ → bell count
    """

    queryset = Notification.objects.none()

    serializer_class = NotificationListSerializer

    def get_queryset(self):
        return get_user_notifications(self.request.user)

    @action(
        detail=False,
        methods=["post"],
        url_path="mark-read",
        serializer_class=NotificationBulkActionSerializer,
    )
    def mark_read(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ids = serializer.validated_data.get("ids")

        updated = mark_selected_as_read(request.user, ids) if ids else mark_all_as_read(request.user)

        return Response(
            {"success": True, "data": {"updated": updated, "message": "Notifications marked as read"}},
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=["get"], url_path="unread-count")
    def unread_count(self, request):
        return Response({"success": True, "data": {"count": unread_count(request.user)}})
