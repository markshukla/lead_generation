from django.contrib import admin
from django.utils import timezone

from apps.notifications.models import Notification
from apps.notifications.choices import NotificationStatus


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display         = ("id", "user", "channel", "title", "status", "is_read", "created_at")
    list_filter          = ("status", "channel", "created_at")
    search_fields        = ("title", "body", "user__email")
    ordering             = ("-created_at",)
    date_hierarchy       = "created_at"
    list_select_related  = ("user",)
    readonly_fields      = ("id", "created_at", "sent_at", "read_at", "last_error")
    fieldsets            = (
        ("User",     {"fields": ("user",)}),
        ("Content",  {"fields": ("channel", "title", "body", "data")}),
        ("Status",   {"fields": ("status", "read_at", "sent_at", "last_error")}),
        ("Meta",     {"fields": ("id", "created_at")}),
    )
    actions = ["mark_as_read"]

    @admin.display(boolean=True, description="Read?")
    def is_read(self, obj):
        return obj.read_at is not None

    @admin.action(description="Mark selected notifications as READ")
    def mark_as_read(self, request, queryset):
        updated = queryset.filter(read_at__isnull=True).update(
            status=NotificationStatus.READ,
            read_at=timezone.now(),
        )
        self.message_user(request, f"{updated} notifications marked as read.")

    def has_delete_permission(self, request, obj=None):
        return False

    def get_actions(self, request):
        actions = super().get_actions(request)
        actions.pop("delete_selected", None)
        return actions
