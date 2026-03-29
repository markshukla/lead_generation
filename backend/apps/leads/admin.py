from django.contrib import admin

from apps.leads.models import Lead


@admin.register(Lead)
class LeadAdmin(admin.ModelAdmin):
    list_display  = ("id", "full_name", "email", "company_name", "status", "owner", "report_to", "job_titles")
    list_filter   = ("status", "lead_source", "country", "report_to")
    search_fields = ("first_name", "last_name", "email", "company_name")
    readonly_fields = ("created_at", "updated_at", "company_domain")
    ordering      = ("-created_at",)

    fieldsets = (
        ("Ownership", {
            "fields": ("owner", "report_to")
        }),
        ("Identity", {
            "fields": ("first_name", "last_name", "role", "email", "phone")
        }),
        ("Company Info", {
            "fields": ("company_name", "company_domain", "industry")
        }),
        ("Location", {
            "fields": ("address", "city", "country", "timezone")
        }),
        ("Status & Tracking", {
            "fields": ("lead_source", "status", "referred_through", "notes")
        }),
        ("Metadata", {
            "fields": ("created_at", "updated_at"),
            "classes": ("collapse",)
        }),
    )

    @admin.display(description="Name")
    def full_name(self, obj):
        return f"{obj.first_name} {obj.last_name}".strip()

    @admin.display(description="Job Titles")
    def job_titles(self, obj):
        titles = []
        for job in obj.jobs.all():
            t = getattr(job, "client_job_designation", None) or getattr(job, "market_job_designation", None)
            if t:
                titles.append(t)
        return ", ".join(titles) or "—"
