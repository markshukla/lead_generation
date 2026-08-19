"""
BenchPoolCandidate Model
========================
Independent bench-pool person record (Phase 1 — no FK to Candidate).

Mirrors Candidate field groups for parity. ``additional_information`` holds
future dynamic/custom attributes without schema churn.

Future integration: add optional ``candidate_id`` FK (see constants.FUTURE_CANDIDATE_LINK_FIELD).
"""

from django.contrib.auth import get_user_model
from django.contrib.postgres.fields import ArrayField
from django.contrib.postgres.indexes import GinIndex
from django.db import models
from django.db.models import Q
from phonenumber_field.modelfields import PhoneNumberField

from apps.benchpool.choices import BulkImportState, CandidateSource, CandidateStatus
from apps.benchpool.constants import (
    benchpool_offer_letter_upload_path,
    benchpool_resume_upload_path,
)
from core.models import BaseModel

User = get_user_model()


class BenchPoolCandidate(BaseModel):
    """Bench pool candidate — structurally aligned with Candidate, separate table."""

    # ----- Identity -------------------------------------------------------
    primary_email = models.EmailField(
        max_length=254,
        db_index=True,
        help_text="Main contact email. Unique among active bench pool records.",
    )
    secondary_emails = ArrayField(
        base_field=models.EmailField(),
        default=list,
        blank=True,
        help_text="Additional emails found from email sync / signatures.",
    )
    full_name = models.CharField(max_length=200, help_text="Candidate's full name.")
    phone = PhoneNumberField(
        blank=True,
        null=True,
        region="IN",
        help_text="Contact phone (default region: India).",
    )

    # ----- Professional ---------------------------------------------------
    current_location = models.CharField(max_length=255, blank=True, null=True)
    preferred_location = models.CharField(max_length=255, blank=True, null=True)
    current_title = models.CharField(max_length=255, blank=True, null=True)
    current_company = models.CharField(max_length=255, blank=True, null=True)
    current_designation = models.CharField(max_length=255, blank=True, null=True)
    designation_applied_for = models.CharField(max_length=255, blank=True, null=True)
    industry_designation = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        verbose_name="Industry designation",
    )
    years_of_experience = models.DecimalField(
        max_digits=4,
        decimal_places=2,
        blank=True,
        null=True,
    )

    # ----- Compensation ---------------------------------------------------
    current_ctc = models.DecimalField(max_digits=12, decimal_places=2, blank=True, null=True)
    expected_ctc = models.DecimalField(max_digits=12, decimal_places=2, blank=True, null=True)
    notice_period = models.CharField(max_length=100, blank=True, null=True)
    expected_joining = models.DateField(blank=True, null=True, verbose_name="Expected joining")

    # ----- Online Profiles ------------------------------------------------
    linkedin_url = models.URLField(blank=True, null=True, db_index=True)
    github_url = models.URLField(blank=True, null=True)
    portfolio_url = models.URLField(blank=True, null=True)

    # ----- Taxonomy -------------------------------------------------------
    status = models.CharField(
        max_length=30,
        choices=CandidateStatus.choices,
        default=CandidateStatus.NEW,
        db_index=True,
    )
    source = models.CharField(
        max_length=30,
        choices=CandidateSource.choices,
        default=CandidateSource.MANUAL,
        db_index=True,
    )
    bulk_import_state = models.CharField(
        max_length=20,
        choices=BulkImportState.choices,
        default=BulkImportState.NA,
        db_index=True,
    )
    skills = ArrayField(
        base_field=models.CharField(max_length=100),
        default=list,
        blank=True,
    )
    tags = ArrayField(
        base_field=models.CharField(max_length=100),
        default=list,
        blank=True,
    )

    # ----- Documents ------------------------------------------------------
    resume = models.FileField(upload_to=benchpool_resume_upload_path, blank=True, null=True)
    offer_letter = models.FileField(upload_to=benchpool_offer_letter_upload_path, blank=True, null=True)

    # ----- Relations ------------------------------------------------------
    user = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="benchpool_candidates",
        help_text="Recruiter who owns / manages this bench pool record.",
    )
    linkedin_raw_data = models.OneToOneField(
        "email_sync.LinkedInRawData",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="benchpool_candidate",
        help_text="Optional LinkedIn scrape source (same shape as Candidate).",
    )

    # ----- Bench pool extension -------------------------------------------
    additional_information = models.JSONField(
        default=dict,
        blank=True,
        help_text="Future dynamic/custom bench pool attributes.",
    )

    class Meta:
        db_table = "benchpool_candidate"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["primary_email"],
                condition=Q(is_active=True),
                name="uniq_benchpool_primary_email_active",
            ),
        ]
        indexes = [
            models.Index(fields=["user", "-created_at"], name="benchpool_user_created_idx"),
            models.Index(
                fields=["-created_at"],
                condition=Q(is_active=True),
                name="benchpool_active_created_idx",
            ),
            models.Index(fields=["status", "user"], name="benchpool_status_user_idx"),
            models.Index(fields=["full_name"], name="benchpool_full_name_idx"),
            GinIndex(fields=["skills"], name="benchpool_skills_gin"),
        ]

    def __str__(self) -> str:
        return f"{self.full_name} <{self.primary_email}>"
