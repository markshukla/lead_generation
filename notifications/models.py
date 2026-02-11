import uuid
from django.conf import settings
from django.db import models
from django.utils import timezone
from .choices import NotificationChannel, NotificationStatus

class NotificationQuerySet(models.QuerySet):
    def unread(self):
        return self.filter(read_at__isnull=True)

    def mark_all_read(self):
        return self.update(status=NotificationStatus.READ, read_at=timezone.now())

    def mark_ids_read(self, ids):
        return self.filter(id__in=ids).update(status=NotificationStatus.READ, read_at=timezone.now())


class Notification(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notifications",
    )

    category = models.CharField(
        max_length=50,
        default="general",
        db_index=True,
        help_text="e.g. 'order_update', 'friend_request'"
    )

    channel = models.CharField(
        max_length=20,
        choices=NotificationChannel.choices,
        default=NotificationChannel.IN_APP,
    )

    title = models.CharField(max_length=255)
    body = models.TextField(blank=True)
    data = models.JSONField(default=dict, blank=True)

    status = models.CharField(
        max_length=20,
        choices=NotificationStatus.choices,
        default=NotificationStatus.PENDING,
        db_index=True,
    )

    read_at = models.DateTimeField(null=True, blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    objects = NotificationQuerySet.as_manager()

    class Meta:
        db_table = "notification"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "status", "-created_at"]),
            models.Index(fields=["user", "-created_at"]),
        ]

    def mark_as_read(self):
        """Mark this single notification as read."""
        if not self.read_at:
            self.read_at = timezone.now()
            self.status = NotificationStatus.READ
            self.save(update_fields=['read_at', 'status'])

    def __str__(self):
        return f"{self.user} | {self.category} | {self.title}"
