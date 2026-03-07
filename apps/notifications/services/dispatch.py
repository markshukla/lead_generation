from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone

from apps.notifications.models import Notification
from apps.notifications.choices import NotificationChannel, NotificationStatus


def dispatch_outlook_sync(*, users, title: str, body: str, base_key: str):
    """
    Sends emails for rows that are still PENDING.
    Claiming PENDING->PROCESSING prevents duplicate sends.
    """
    for user in users:
        if not getattr(user, "email", None):
            continue

        notif_key = f"{base_key}:user:{user.id}:ch:{NotificationChannel.EMAIL}"

        claimed = Notification.objects.filter(
            user=user,
            channel=NotificationChannel.EMAIL,
            notification_key=notif_key,
            status=NotificationStatus.PENDING,
        ).update(status=NotificationStatus.PROCESSING)

        if not claimed:
            continue

        try:
            send_mail(
                subject=title,
                message=body,
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
            )
            Notification.objects.filter(
                user=user,
                channel=NotificationChannel.EMAIL,
                notification_key=notif_key,
            ).update(
                status=NotificationStatus.SENT,
                sent_at=timezone.now(),
                last_error="",
            )
        except Exception as e:
            Notification.objects.filter(
                user=user,
                channel=NotificationChannel.EMAIL,
                notification_key=notif_key,
            ).update(
                status=NotificationStatus.FAILED,
                last_error=str(e),
            )
