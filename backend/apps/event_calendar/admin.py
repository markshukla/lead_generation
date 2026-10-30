from django.contrib import admin
from apps.event_calendar.models import CalendarEvent, CalendarEventRecipient, CalendarEventAttachment


class CalendarEventRecipientInline(admin.TabularInline):
    model = CalendarEventRecipient
    extra = 1


class CalendarEventAttachmentInline(admin.TabularInline):
    model = CalendarEventAttachment
    extra = 1


@admin.register(CalendarEvent)
class CalendarEventAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "subject",
        "created_by",
        "entity_type",
        "client",
        "candidate",
        "start_at",
        "end_at",
    )
    list_filter = ("start_at", "created_by", "entity_type")
    search_fields = ("subject", "description")
    ordering = ("-start_at",)
    inlines = [CalendarEventRecipientInline, CalendarEventAttachmentInline]
