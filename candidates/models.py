# candidates/models.py
from django.db import models
from django.db.models import Q
from django.contrib.auth import get_user_model
from django.contrib.postgres.fields import ArrayField

from core.models import BaseModel
from communication.models import LinkedInRawData
from candidates.choices import CandidateSource, CandidateStatus

User = get_user_model()


class Candidate(BaseModel):
    primary_email = models.EmailField(max_length=50, db_index=True)
    secondary_emails = ArrayField(
        base_field=models.EmailField(),
        default=list,
        blank=True,
        help_text="Other emails found from email sync / signatures.",
    )

    full_name = models.CharField(max_length=200)
    phone = models.CharField(max_length=50, blank=True, null=True)
    current_location = models.CharField(max_length=255, blank=True, null=True)
    preferred_location = models.CharField(max_length=255, blank=True, null=True)
    current_title = models.CharField(max_length=255, blank=True, null=True)
    current_company = models.CharField(max_length=255, blank=True, null=True)
    linkedin_url = models.URLField(blank=True, null=True, db_index=True)
    github_url = models.URLField(blank=True, null=True)
    portfolio_url = models.URLField(blank=True, null=True)
    designation_applied_for = models.CharField(max_length=255, blank=True, null=True)
    current_designation = models.CharField(max_length=255, blank=True, null=True)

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
    user = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="candidates",
        help_text="Recruiter who owns/manages this candidate.",
    )

    linkedin_raw_data = models.OneToOneField(
        LinkedInRawData,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="candidate",
    )

    skills = ArrayField(
        base_field=models.CharField(max_length=50),
        default=list,
        blank=True,
    )
    tags = ArrayField(
        base_field=models.CharField(max_length=50),
        default=list,
        blank=True,
    )

    notes = models.TextField(blank=True)
    resume = models.FileField(upload_to="resumes/", blank=True, null=True)
    offer_letter = models.FileField(upload_to="offer_letters/", blank=True, null=True)
    notice_period = models.CharField(max_length=100, blank=True, null=True)
    expected_ctc = models.DecimalField(
        max_digits=10, decimal_places=2, blank=True, null=True)
    current_ctc = models.DecimalField(
        max_digits=10, decimal_places=2, blank=True, null=True)
    years_of_experience = models.DecimalField(
        max_digits=4, decimal_places=2, blank=True, null=True)
    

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
            models.Index(fields=["status", "user"]),
            models.Index(fields=["linkedin_url"]),
        ]

    def __str__(self):
        return f"{self.full_name} ({self.primary_email})"
