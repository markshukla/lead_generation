from django.contrib import admin
from .models import Lead

@admin.register(Lead)
class LeadAdmin(admin.ModelAdmin):
    list_display = ['full_name', 'email', 'job_titles']

    
    def full_name(self, obj):
        return f"{obj.first_name} {obj.last_name}"
    full_name.short_description = "Name"


    def job_titles(self, obj):
        jobs = obj.jobs.all()  
        return ", ".join([job.title for job in jobs])
    job_titles.short_description = "Job Titles"
