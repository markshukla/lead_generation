from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response
from notifications.models import Notification
from .serializers import (
    NotificationListSerializer,
    NotificationBulkActionSerializer,
)
from .services import (
    get_user_notifications,
    mark_all_as_read,
    unread_count,
)


class NotificationViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Notifications API (Read-only)

    Endpoints:
    GET    /notifications/               -> List user notifications
    GET    /notifications/{id}/           -> Retrieve single notification
    POST   /notifications/mark-read/      -> Mark all / selected as read
    GET    /notifications/unread-count/   -> Bell icon count
    """

    serializer_class = NotificationListSerializer
  

    def get_queryset(self):
        return get_user_notifications(self.request.user)

    # -------------------------------------------------
    #  Bulk Mark Read
    # -------------------------------------------------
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

        if ids:
            from .services import mark_selected_as_read
            updated = mark_selected_as_read(request.user, ids)
        else:
            updated = mark_all_as_read(request.user)

        return Response(
            {
                "updated": updated,
                "message": "Notifications marked as read",
            },
            status=status.HTTP_200_OK,
        )

    @action(
        detail=False,
        methods=["get"],
        url_path="unread-count",
    )
    def unread_count(self, request):
        count = unread_count(request.user)
        return Response({"count": count})
