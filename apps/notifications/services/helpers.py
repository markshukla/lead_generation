from django.utils import timezone
from apps.notifications.models import Notification
from apps.notifications.choices import NotificationStatus

def get_user_notifications(user):
    return Notification.objects.filter(user=user)

def mark_all_as_read(user):
    return Notification.objects.filter(
        user=user,
        read_at__isnull=True
    ).update(
        status=NotificationStatus.READ,
        read_at=timezone.now()
    )

def unread_count(user):
    return Notification.objects.filter(
        user=user,
        read_at__isnull=True
    ).count()

def mark_selected_as_read(user, ids):
    return Notification.objects.filter(user=user, id__in=ids).update(
        status=NotificationStatus.READ,
        read_at=timezone.now()
    )
