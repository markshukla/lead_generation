from django.contrib import admin

from master.models import Location


@admin.register(Location)
class LocationAdmin(admin.ModelAdmin):
    list_display = ("display_label", "city", "state", "tier", "is_active")
    list_filter = ("tier", "state", "is_active")
    search_fields = ("display_label", "city", "state", "aliases")
    ordering = ("tier", "display_label")
