from django.contrib import admin
from leads.models import Lead


@admin.register(Lead)
class LeadAdmin(admin.ModelAdmin):
    list_display = ("id", "full_name", "email", "job_titles")
    search_fields = ("first_name", "last_name", "email")  # required for autocomplete
    ordering = ("-created_at",) if hasattr(Lead, "created_at") else ()

    @admin.display(description="Name")
    def full_name(self, obj):
        return f"{obj.first_name} {obj.last_name}".strip()

    @admin.display(description="Job Titles")
    def job_titles(self, obj):
        titles = []
        for job in obj.jobs.all():
            if getattr(job, "client_job_designation", None):
                titles.append(job.client_job_designation)
            elif getattr(job, "market_job_designation", None):
                titles.append(job.market_job_designation)
        return ", ".join([t for t in titles if t])
