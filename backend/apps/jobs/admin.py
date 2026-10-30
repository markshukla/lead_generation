from django.contrib import admin
from django.utils.html import format_html

from apps.jobs.models import JobDescription


@admin.register(JobDescription)
class JobDescriptionAdmin(admin.ModelAdmin):
    list_display    = ["job_title", "lead_link", "owner", "job_type", "job_location", "is_archived", "created_at"]
    list_filter     = ["created_at", "job_type", "is_archived"]
    search_fields   = [
        "client_job_designation", "industry_designation",
        "client__company_name", "lead__email",
    ]
    readonly_fields = ["created_at", "updated_at"]

    def save_model(self, request, obj, form, change):
        obj.full_clean()
        super().save_model(request, obj, form, change)

    @admin.display(description="Job Title")
    def job_title(self, obj):
        return obj.client_job_designation or obj.industry_designation or "—"

    @admin.display(description="Client")
    def lead_link(self, obj):
        if obj.lead_id:
            url = f"/admin/leads/lead/{obj.lead_id}/change/"
            return format_html('<a href="{}">{}</a>', url, obj.lead.company_name)
        return "—"
