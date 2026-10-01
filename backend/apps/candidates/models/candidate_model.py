"""
Candidate Model
===============
Core domain object representing a job candidate in the system.
Linked to a recruiter (User), an optional LinkedIn data source,
and supports file uploads for resume and offer letter.
"""

from django.contrib.auth import get_user_model
from django.contrib.postgres.fields import ArrayField
from django.contrib.postgres.indexes import GinIndex
from django.db import models
from django.db.models import Q
from phonenumber_field.modelfields import PhoneNumberField

from apps.candidates.choices import BulkImportState, CandidateSource, CandidateStatus
from core.models import BaseModel
from core.storage_paths import build_dated_storage_path


User = get_user_model()


def candidate_resume_upload_path(instance, filename: str) -> str:
    return build_dated_storage_path("resumes", filename)


def candidate_offer_letter_upload_path(instance, filename: str) -> str:
    return build_dated_storage_path("offer_letters", filename)


class Candidate(BaseModel):
    """
    A job candidate managed by the platform.

    Fields are grouped into:
      - Identity   : email, name, phone
      - Professional: title, company, location, experience
      - Compensation: CTC, notice period
      - Online      : LinkedIn, GitHub, portfolio
      - Taxonomy    : skills, tags, status, source
      - Documents   : resume, offer_letter
      - Relations   : user (recruiter), linkedin_raw_data
    """

    # ----- Identity -------------------------------------------------------
    primary_email = models.EmailField(
        max_length=254,
        db_index=True,
        help_text="Main contact email. Unique among active candidates.",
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
        help_text="Candidate contact phone (default region: India).",
    )

    # ----- Professional ---------------------------------------------------
    current_location     = models.CharField(max_length=255, blank=True, null=True, help_text="City or region where the candidate currently lives.")
    preferred_location   = models.CharField(max_length=255, blank=True, null=True, help_text="City or region the candidate wants to relocate to.")
    current_title        = models.CharField(max_length=255, blank=True, null=True, help_text="Current job title (e.g. Software Engineer).")
    current_company      = models.CharField(max_length=255, blank=True, null=True, help_text="Current employer name.")
    current_designation  = models.CharField(max_length=255, blank=True, null=True, help_text="Current formal designation.")
    designation_applied_for = models.CharField(max_length=255, blank=True, null=True, help_text="The role they are being interviewed for.")
    industry_designation = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        verbose_name="Industry designation",
        help_text="Standard / industry-facing title for this candidate (aligned with job industry designation).",
    )
    years_of_experience  = models.DecimalField(max_digits=4, decimal_places=2, blank=True, null=True, help_text="Total years of professional experience.")

    # ----- Compensation ---------------------------------------------------
    current_ctc    = models.DecimalField(max_digits=12, decimal_places=2, blank=True, null=True, help_text="Current Cost to Company (Annual).")
    expected_ctc   = models.DecimalField(max_digits=12, decimal_places=2, blank=True, null=True, help_text="Expected Cost to Company (Annual).")
    notice_period  = models.CharField(max_length=100, blank=True, null=True, help_text="Notice period duration (e.g. 30 Days, Immediate).")
    expected_joining = models.DateField(
        blank=True,
        null=True,
        verbose_name="Expected joining",
        help_text="Expected date the candidate can join the role.",
    )

    # ----- Online Profiles ------------------------------------------------
    linkedin_url   = models.URLField(blank=True, null=True, db_index=True, help_text="Link to LinkedIn profile.")
    github_url     = models.URLField(blank=True, null=True, help_text="Link to GitHub profile.")
    portfolio_url  = models.URLField(blank=True, null=True, help_text="Link to personal portfolio or website.")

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
        help_text="Bulk import draft vs final; distinct from interview pipeline status.",
    )
    skills = ArrayField(
        base_field=models.CharField(max_length=100),
        default=list,
        blank=True,
        help_text="List of technical or professional skills (e.g. Python, React).",
    )
    tags = ArrayField(
        base_field=models.CharField(max_length=100),
        default=list,
        blank=True,
        help_text="Internal tracking tags (e.g. Urgent, Relocating).",
    )

    # ----- Documents ------------------------------------------------------
    resume       = models.FileField(upload_to=candidate_resume_upload_path, blank=True, null=True, help_text="Candidate's CV/Resume document.")
    resume_raw_text = models.TextField(
        blank=True,
        null=True,
        help_text="Plain text extracted deterministically from the uploaded resume document.",
    )
    resume_ai_recovery_text = models.TextField(
        blank=True,
        null=True,
        help_text=(
            "AI-derived structured recovery when document extraction failed or was unusable. "
            "Not original resume document text."
        ),
    )
    short_summary = models.TextField(
        blank=True,
        null=True,
        help_text="Report-friendly 1–2 line candidate overview (generated from profile + resume).",
    )
    offer_letter = models.FileField(upload_to=candidate_offer_letter_upload_path, blank=True, null=True, help_text="Drafted or signed offer letter.")

    # ----- Relations ------------------------------------------------------
    user = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="candidates",
        help_text="Recruiter who owns / manages this candidate.",
    )
    linkedin_raw_data = models.OneToOneField(
        "email_sync.LinkedInRawData",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="candidate",
        help_text="Raw structured data extracted from LinkedIn scrape.",
    )

    class Meta:
        db_table = "candidate"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["primary_email"],
                condition=Q(is_active=True),
                name="uniq_candidate_primary_email_active",
            ),
        ]
        indexes = [
            models.Index(fields=["user", "-created_at"], name="candidate_user_created_idx"),
            models.Index(
                fields=["-created_at"],
                condition=Q(is_active=True),
                name="candidate_active_created_idx",
            ),
            models.Index(fields=["status", "user"]),
            models.Index(fields=["linkedin_url"]),
            models.Index(fields=["years_of_experience"], name="candidate_yoe_idx"),
            models.Index(fields=["current_ctc"], name="candidate_cur_ctc_idx"),
            models.Index(fields=["expected_ctc"], name="candidate_exp_ctc_idx"),
            models.Index(fields=["expected_joining"], name="candidate_exp_join_idx"),
            models.Index(fields=["full_name"], name="candidate_full_name_btree_idx"),
            GinIndex(fields=["skills"], name="candidate_skills_gin"),
            GinIndex(
                fields=["full_name"],
                name="candidate_full_name_trgm",
                opclasses=["gin_trgm_ops"],
            ),
            GinIndex(
                fields=["current_designation"],
                name="candidate_cur_desig_trgm",
                opclasses=["gin_trgm_ops"],
            ),
            GinIndex(
                fields=["current_title"],
                name="candidate_cur_title_trgm",
                opclasses=["gin_trgm_ops"],
            ),
            GinIndex(
                fields=["industry_designation"],
                name="candidate_ind_desig_trgm",
                opclasses=["gin_trgm_ops"],
            ),
            GinIndex(
                fields=["designation_applied_for"],
                name="candidate_desig_appl_trgm",
                opclasses=["gin_trgm_ops"],
            ),
        ]

    def __str__(self) -> str:
        return f"{self.full_name} <{self.primary_email}>"
