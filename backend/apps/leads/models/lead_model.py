"""
Lead Model
==========
Contact person (HR / CEO / Founder / Manager / Personal).
Company info is optional (for freelancers/personal contacts).
"""

from django.db import models
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from phonenumber_field.modelfields import PhoneNumberField

from core.enums import LeadStatusChoice
from core.models import BaseModel

User = get_user_model()


class Lead(BaseModel):
    """
    A lead represents a contact person at a client company.

    Field groups:
        - Identity   : name, role, email, phone
        - Company    : name, domain, industry, address
        - Status     : status, lead_source, referred_through, notes
        - Ownership  : owner (recruiter), report_to (client-side manager)
    """

    # ---------------------------------------------------------------------
    # Ownership
    # ---------------------------------------------------------------------
    owner = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="leads",
        help_text="Recruiter who owns this contact.",
    )

    client_organization = models.ForeignKey(
        "companies.ClientOrganization",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="leads",
        help_text="Canonical hiring client for client-level authorization.",
    )

    report_to = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="direct_reports",
        help_text=(
            "Select the manager/supervisor this lead reports to "
            "within the same company."
        ),
    )

    # ---------------------------------------------------------------------
    # Identity
    # ---------------------------------------------------------------------
    first_name = models.CharField(
        max_length=50,
        help_text="Lead's first name.",
    )

    last_name = models.CharField(
        max_length=50,
        blank=True,
        help_text="Lead's last name (optional).",
    )

    role = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        help_text="HR / CEO / Manager / Freelancer",
    )

    email = models.EmailField(
        unique=True,
        help_text="Unique contact email.",
    )

    phone = PhoneNumberField(
        blank=True,
        null=True,
        region="IN",
        help_text="Contact phone number (default region: India).",
    )

    # ---------------------------------------------------------------------
    # Company
    # ---------------------------------------------------------------------
    company_name = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Name of the lead's company.",
    )

    company_domain = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        db_index=True,
        help_text="Derived from email domain (e.g., google.com).",
    )

    industry = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        help_text="Sector or industry of the company.",
    )

    address = models.TextField(
        blank=True,
        null=True,
        help_text="Full physical address.",
    )

    city = models.CharField(
        max_length=50,
        blank=True,
        null=True,
        help_text="City of residence or operations.",
    )

    country = models.CharField(
        max_length=50,
        blank=True,
        null=True,
        help_text="Country of residence or operations.",
    )

    timezone = models.CharField(
        max_length=50,
        blank=True,
        null=True,
        help_text="Local timezone (e.g., America/New_York).",
    )

    # ---------------------------------------------------------------------
    # Status
    # ---------------------------------------------------------------------
    lead_source = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        help_text="Microsoft Graph / Manual / Referral / WhatsApp / Other",
    )

    status = models.CharField(
        max_length=20,
        choices=LeadStatusChoice.choices,
        default=LeadStatusChoice.NEW,
        help_text="Current stage in the pipeline.",
    )

    referred_through = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        help_text="Name or source of the referrer.",
    )

    notes = models.TextField(
        max_length=500,
        blank=True,
        null=True,
        help_text="Additional information about the lead.",
    )

    # ---------------------------------------------------------------------
    # Meta
    # ---------------------------------------------------------------------
    class Meta:
        db_table = "leads"
        indexes = [
            models.Index(fields=["company_domain"]),
            models.Index(fields=["company_name"]),
            models.Index(fields=["email"]),
            models.Index(fields=["owner", "-created_at"], name="lead_owner_created_idx"),
        ]

    # ---------------------------------------------------------------------
    # String Representation
    # ---------------------------------------------------------------------
    def __str__(self) -> str:
        full_name = f"{self.first_name} {self.last_name}".strip()
        if self.company_name:
            return f"{full_name} ({self.company_name})"
        return f"{full_name} (Personal)"

    # ---------------------------------------------------------------------
    # Validation
    # ---------------------------------------------------------------------
    
    def clean(self):
        super().clean()

        #  Prevent self-reporting
        if self.report_to_id and self.report_to_id == self.id:
            raise ValidationError(
                {"report_to": "A lead cannot report to itself."}
        )

        # Prevent cross-company reporting
        if self.report_to:
            if not self.company_name:
                raise ValidationError(
                    {"company_name": "Company must be set if reporting manager is selected."}
                )
            if self.report_to.company_name != self.company_name:
                raise ValidationError(
                    {"report_to": "A lead can only report to a manager within the same company."}
                )