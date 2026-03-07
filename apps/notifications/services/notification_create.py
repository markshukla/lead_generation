from django.conf import settings
from django.utils import timezone
from apps.notifications.models import Notification
from apps.notifications.choices import NotificationChannel, NotificationStatus
from apps.notifications.services.dispatch import dispatch_outlook_sync



def _dedupe_users(users):
    seen = set()
    out = []
    for u in users or []:
        if not u:
            continue
        if u.id in seen:
            continue
        seen.add(u.id)
        out.append(u)
    return out


def _default_channels():
    chs = getattr(settings, "NOTIFICATIONS", {}).get("ENABLED_CHANNELS", None)
    return chs or [NotificationChannel.IN_APP]


def create_notifications(
    *,
    users,
    title: str,
    body: str,
    category: str = "general",
    base_key: str | None,
    data: dict | None = None,
    channels: list[str] | None = None,
    dispatch_sync: bool = True,   # later you can set False and let Celery dispatch
):
    """
    Creates one Notification row per (user, channel).
    Idempotency: requires base_key for non-IN_APP channels (and recommended always).
    """
    data = data or {}
    channels = channels or _default_channels()
    users = _dedupe_users(users)
    now = timezone.now()

    # Enforce idempotency for any channel that can “send”
    non_inapp = any(ch != NotificationChannel.IN_APP for ch in channels)
    if non_inapp and not base_key:
        raise ValueError("base_key is required for non in-app channels (email/sms/push)")

    rows = []
    for user in users:
        for ch in channels:
            if ch == NotificationChannel.IN_APP and not getattr(settings, "NOTIFICATIONS", {}).get("INAPP_ENABLED", True):
                continue

            notif_key = f"{base_key}:user:{user.id}:ch:{ch}" if base_key else None

            rows.append(Notification(
                user=user,
                category=category,
                title=title,
                body=body,
                data=data,
                channel=ch,
                notification_key=notif_key,
                status=(NotificationStatus.SENT if ch == NotificationChannel.IN_APP else NotificationStatus.PENDING),
                sent_at=(now if ch == NotificationChannel.IN_APP else None),
            ))

    Notification.objects.bulk_create(rows, ignore_conflicts=True)

    # Optional sync dispatch (temporary). Later replace with Celery tasks.
    if dispatch_sync and getattr(settings, "NOTIFICATIONS", {}).get("EMAIL_ENABLED", False) and NotificationChannel.EMAIL in channels:
        dispatch_outlook_sync(users=users, title=title, body=body, base_key=base_key)

