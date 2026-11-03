"""
JobDescription Model
====================
A Job Description linked to a Lead (client).
"""

from django.conf import settings
from django.contrib.postgres.fields import ArrayField
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone

from core import enums
from core.models import BaseModel
from core.storage_paths import build_dated_storage_path
from apps.jobs.job_refer_link_validation import validate_job_refer_links_list


def job_jd_upload_path(instance, filename: str) -> str:
    """Store JD uploads under dated keys to avoid overwrites by filename."""
    return build_dated_storage_path("jd_descriptions", filename)


class JobDescription(BaseModel):
    """
    Represents a job opening associated with a lead (client company).

    Fields:
      - lead              : the client lead this job is for
      - client_job_id     : client's internal job reference
      - designations      : client-facing title and industry designation
      - salary            : min/max + currency
      - experience        : min/max years
      - job_location      : location string
      - job_type          : full-time / part-time / contract etc. (from enums)
      - jd_description    : optional uploaded JD file
      - tags              : internal labels (e.g. priority, campaign)
    """

    lead = models.ForeignKey(
        "leads.Lead",
        on_delete=models.CASCADE,
        related_name="jobs",
        help_text="The Lead (client) offering this job.",
    )

    client_job_id           = models.IntegerField(null=True, blank=True, help_text="The client's internal ID for this requisition.")
    client_job_designation  = models.CharField(max_length=100, null=True, blank=True, help_text="The exact title the client uses.")
    industry_designation    = models.CharField(
        max_length=100,
        null=True,
        blank=True,
        verbose_name="Industry designation",
        help_text="Standard / industry-facing role title (aligned with candidate industry designation).",
    )

    salary_min      = models.PositiveIntegerField(null=True, blank=True, help_text="Minimum salary boundary.")
    salary_max      = models.PositiveIntegerField(null=True, blank=True, help_text="Maximum salary boundary.")
    salary_currency = models.CharField(max_length=10, null=True, blank=True, help_text="Currency code (e.g. USD, INR).")

    experience_min  = models.PositiveIntegerField(null=True, blank=True, help_text="Minimum years of experience required.")
    experience_max  = models.PositiveIntegerField(null=True, blank=True, help_text="Maximum years of experience permitted.")

    job_location    = models.CharField(max_length=100, null=True, blank=True, help_text="Physical location or 'Remote'.")
    job_type        = models.CharField(
        max_length=20,
        choices=enums.JobTypeChoice.choices,
        default=enums.JobTypeChoice.FULL_TIME,
        help_text="Employment arrangement (Full Time, Contract, etc).",
    )

    status          = models.CharField(
        max_length=20,
        choices=enums.JobStatusChoice.choices,
        default=enums.JobStatusChoice.OPEN,
        db_index=True,
        help_text="Job posting status (Open, Closed, On Hold, Draft).",
    )

    is_archived = models.BooleanField(
        default=False,
        db_index=True,
        help_text="Hidden from default job lists; does not delete related pipeline data.",
    )
    archived_at = models.DateTimeField(
        null=True,
        blank=True,
        help_text="When this job was archived.",
    )
    archived_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="archived_jobs",
        help_text="User who archived this job.",
    )

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="owned_jobs",
        help_text="Internal recruiter responsible for managing this job.",
    )

    deleted_at = models.DateTimeField(
        null=True,
        blank=True,
        help_text="When this job was soft-deleted (used for retention purge).",
    )
    deleted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="deleted_jobs",
        help_text="User who soft-deleted this job.",
    )

    jd_description  = models.FileField(
        upload_to=job_jd_upload_path,
        null=True,
        blank=True,
        help_text="Original Job Description file upload.",
    )
    jd_raw_text = models.TextField(blank=True, null=True, help_text="Raw extracted text from the JD for LLM scoring.")

    tags = ArrayField(
        base_field=models.CharField(max_length=100),
        default=list,
        blank=True,
        help_text="Internal tracking tags for this posting (e.g. Urgent, Priority).",
    )
    mandatory_skills = models.JSONField(
        default=list,
        blank=True,
        help_text="Structured must-have skills parsed or entered from the JD.",
    )
    optional_skills = models.JSONField(
        default=list,
        blank=True,
        help_text="Structured nice-to-have skills parsed or entered from the JD.",
    )
    key_responsibilities = models.JSONField(
        default=list,
        blank=True,
        help_text="Structured responsibilities parsed or entered from the JD.",
    )
    job_refer_links = models.JSONField(
        default=list,
        blank=True,
        help_text="External URLs for this job posting (LinkedIn, company careers page, etc.).",
    )
    activity_timeline = models.JSONField(
        default=list,
        blank=True,
        help_text="Manual recruiter notes for the job workspace activity timeline (list of strings).",
    )
    next_actions = models.JSONField(
        default=list,
        blank=True,
        help_text="Manual recruiter notes for job workspace next actions (list of strings).",
    )

    last_activity_at = models.DateTimeField(
        db_index=True,
        default=timezone.now,
        help_text="Last meaningful job or job-scoped recruitment activity (sorting).",
    )

    class Meta:
        db_table       = "job_descriptions"
        unique_together = [("lead", "client_job_id")]
        indexes = [
            models.Index(fields=["lead", "-created_at"], name="job_lead_created_idx"),
            models.Index(fields=["lead", "status"], name="job_lead_status_idx"),
            models.Index(fields=["is_archived", "-created_at"], name="job_archived_created_idx"),
            models.Index(fields=["lead", "is_archived"], name="job_lead_archived_idx"),
            models.Index(fields=["owner", "-created_at"], name="job_owner_created_idx"),
            models.Index(fields=["is_active", "deleted_at"], name="job_active_deleted_idx"),
        ]

    def clean(self):
        super().clean()
        if self.job_refer_links is None:
            self.job_refer_links = []
        try:
            self.job_refer_links = validate_job_refer_links_list(self.job_refer_links)
        except ValueError as exc:
            raise ValidationError({"job_refer_links": str(exc)}) from exc

    def __str__(self) -> str:
        return self.client_job_designation or self.industry_designation or "Job"
