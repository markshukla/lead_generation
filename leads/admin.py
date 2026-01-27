from django.contrib import admin
from leads.models import Lead

@admin.register(Lead)
class LeadAdmin(admin.ModelAdmin):
    list_display = ['full_name', 'email', 'job_titles']

    def full_name(self, obj):
        return f"{obj.first_name} {obj.last_name}"
    full_name.short_description = "Name"

    def job_titles(self, obj):
        jobs = obj.jobs.all()
        titles = []
        for job in jobs:
            if job.client_job_designation:
                titles.append(job.client_job_designation)
            elif job.market_job_designation:
                titles.append(job.market_job_designation)
        return ", ".join(titles)

    job_titles.short_description = "Job Titles"



    def job_titles(self, obj):
        jobs = obj.jobs.all()
