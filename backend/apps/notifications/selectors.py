"""
Notification Selectors
======================
Read/query helpers for Notification.
"""

from apps.notifications.models import Notification


def get_user_notifications_queryset(*, user):
    """Return notifications for the given user."""
    return Notification.objects.filter(user=user)


def get_unread_notifications_queryset(*, user):
    """Return unread notifications for the given user."""
    return get_user_notifications_queryset(user=user).filter(read_at__isnull=True)
