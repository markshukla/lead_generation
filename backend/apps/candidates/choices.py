from django.db import models

class CandidateStatus(models.TextChoices):
    NEW = "new", "New"
    CONTACTED = "contacted", "Contacted"
    RESPONDED = "responded", "Responded"
    SCREENING = "screening", "Screening"
    SUBMITTED = "submitted", "Submitted to Client"
    SHORTLISTED = "shortlisted", "Shortlisted" 
    INTERVIEWING = "interviewing", "Interviewing"
    OFFER = "offer", "Offer"
    HIRED = "hired", "Hired"
    REJECTED = "rejected", "Rejected"
    ARCHIVED = "archived", "Archived"


class BulkImportState(models.TextChoices):
    """Lifecycle for candidates created via bulk resume import (not pipeline status)."""
    NA = "na", "N/A"
    DRAFT = "draft", "Draft"
    COMPLETED = "completed", "Completed"


class CandidateSource(models.TextChoices):
    MANUAL = "manual", "Manual Entry"
    LINKEDIN = "linkedin", "LinkedIn"
    EMAIL = "email", "Email"
    REFERRAL = "referral", "Referral"
    JOB_PORTAL = "job_portal", "Job Portal"
    WEBSITE = "website", "Company Website"
    OTHER = "other", "Other"