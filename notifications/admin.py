from django.contrib import admin
from django.utils import timezone

from .models import Notification
from .choices import NotificationStatus, NotificationChannel


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    """
    Admin configuration for Notification model
    """

    # ----------------------------
    # List View
    # ----------------------------
    list_display = (
        "id",
        "user",
        "channel",
        "title",
        "status",
        "is_read",
        "created_at",
    )

    list_filter = (
        "status",
        "channel",
        "created_at",
    )

    search_fields = (
        "title",
        "body",
        "user__username",
        "user__email",
    )

    ordering = ("-created_at",)

    date_hierarchy = "created_at"

    list_select_related = ("user",)

    readonly_fields = (
        "id",
        "created_at",
        "sent_at",
        "read_at",
        "last_error",
    )

    fieldsets = (
        ("User Info", {
            "fields": ("user",)
        }),
        ("Notification Content", {
            "fields": ( "channel", "title", "body", "data")
        }),
        ("Status", {
            "fields": ("status", "read_at", "sent_at", "last_error")
        }),
        ("Meta", {
            "fields": ("id", "created_at")
        }),
    )

    @admin.display(boolean=True, description="Read?")
    def is_read(self, obj):
        return obj.read_at is not None

    actions = ["mark_as_read"]

    @admin.action(description="Mark selected notifications as READ")
    def mark_as_read(self, request, queryset):
        updated = queryset.filter(
            read_at__isnull=True
        ).update(
            status=NotificationStatus.READ,
            read_at=timezone.now()
        )

        self.message_user(
            request,
            f"{updated} notifications marked as read."
        )
