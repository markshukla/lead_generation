from django.contrib import admin

# Register your models here.
# notes/admin.py
from django.contrib import admin

from notes.models import Note


@admin.register(Note)
class NoteAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "target", "short_note", "created_at")
    list_filter = ("created_at",)
    search_fields = (
        "note",
        "user__email",
        "user__first_name",
        "user__last_name",
        "lead__id",
        "candidate__id",
    )
    autocomplete_fields = ("user", "lead", "candidate")
    ordering = ("-created_at",)

    readonly_fields = ("created_at", "updated_at")

    fieldsets = (
        (None, {"fields": ("user", "note")}),
        ("Target", {"fields": ("lead", "candidate")}),
        ("Timestamps", {"fields": ("created_at", "updated_at")}),
    )

    def target(self, obj):
        if obj.lead_id:
            return f"Lead #{obj.lead_id}"
        if obj.candidate_id:
            return f"Candidate #{obj.candidate_id}"
        return "-"
    target.short_description = "Target"

    def short_note(self, obj):
        text = (obj.note or "").strip()
        return text[:60] + ("..." if len(text) > 60 else "")
    short_note.short_description = "Note"
