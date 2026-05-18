from django.contrib import admin

from apps.interviews.models import InterviewQnA


@admin.register(InterviewQnA)
class InterviewQnAAdmin(admin.ModelAdmin):
    list_display = [
        "id",
        "candidate",
        "job",
        "lead",
        "interview_round",
        "interview_status",
        "updated_at",
    ]
    list_filter = ["interview_round", "interview_status", "created_at", "updated_at"]
    search_fields = [
        "candidate__full_name",
        "candidate__primary_email",
        "job__client_job_designation",
        "job__industry_designation",
        "lead__company_name",
    ]
    readonly_fields = ["created_at", "updated_at"]
