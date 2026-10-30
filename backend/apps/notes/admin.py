from django.contrib import admin

from apps.notes.models import Note


@admin.register(Note)
class NoteAdmin(admin.ModelAdmin):
    list_display    = ("id", "user", "target", "short_note", "created_at")
    list_filter     = ("created_at",)
    search_fields   = (
        "note", "user__email", "user__first_name", "user__last_name",
    )
    autocomplete_fields = ("user",)
    ordering        = ("-created_at",)
    readonly_fields = ("created_at", "updated_at")
    fieldsets       = (
        (None,         {"fields": ("user", "note")}),
        ("Target",     {"fields": ("client", "candidate", "job_description")}),
        ("Timestamps", {"fields": ("created_at", "updated_at")}),
    )

    @admin.display(description="Target")
    def target(self, obj):
        if obj.lead_id:
            return f"Lead #{obj.lead_id}"
        if obj.candidate_id:
            return f"Candidate #{obj.candidate_id}"
        if obj.job_description_id:
            return f"Job #{obj.job_description_id}"
        return "—"

    @admin.display(description="Note")
    def short_note(self, obj):
        text = (obj.note or "").strip()
        return text[:60] + ("…" if len(text) > 60 else "")
