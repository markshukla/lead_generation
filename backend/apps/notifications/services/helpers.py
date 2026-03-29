from django.utils import timezone
from apps.notifications import selectors
from apps.notifications.choices import NotificationStatus

def get_user_notifications(user):
    return selectors.get_user_notifications_queryset(user=user)

def mark_all_as_read(user):
    return selectors.get_unread_notifications_queryset(user=user).update(
        status=NotificationStatus.READ,
        read_at=timezone.now()
    )

def unread_count(user):
    return selectors.get_unread_notifications_queryset(user=user).count()

def mark_selected_as_read(user, ids):
    return selectors.get_user_notifications_queryset(user=user).filter(id__in=ids).update(
        status=NotificationStatus.READ,
        read_at=timezone.now()
    )
