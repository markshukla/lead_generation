from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models
from django.db.models import Q

from apps.authentication.manager import UserManager
from core.enums import UserRoleChoice
from core.mixins import CustomFileField
from core.models import BaseModel


# NOTE: User represents an internal EMPLOYEE — Recruiter, Admin, etc.


class User(AbstractUser, BaseModel):
    """
    Core platform user (employee: recruiter, admin, etc.).

    Auth identifier is 'email' (USERNAME_FIELD). Phone is an optional
    alternative — the system accepts login via either.

    Inherits:
      - AbstractUser → password hashing, permissions, is_active / is_staff flags
      - BaseModel    → created_at / updated_at timestamps
    """

    # Remove username — we use email as the login identifier.
    username = None

    email = models.EmailField(
        max_length=254,
        null=True,
        blank=True,
        unique=True,
        help_text="Primary login email. Must be unique when active.",
    )
    phone = models.CharField(
        max_length=20,
        null=True,
        blank=True,
        help_text="Phone number in E.164 format, e.g. +911234567890.",
    )

    role = models.CharField(
        max_length=20,
        choices=UserRoleChoice.choices,
        default=UserRoleChoice.RECRUITER,
        db_index=True,
        help_text="Legacy metadata only — not used for API authorization.",
    )

    account_kind = models.CharField(
        max_length=32,
        choices=[
            ("internal", "Internal employee"),
            ("external_client", "External client user"),
        ],
        default="internal",
        db_index=True,
        help_text="Distinguishes internal employees from external client portal users.",
    )

    internal_role = models.ForeignKey(
        "companies.Role",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="internal_users",
        help_text=(
            "Internal RBAC role (system template: Admin, Recruiter, or BDM). "
            "Authoritative for API permissions when set."
        ),
    )

    external_role = models.ForeignKey(
        "companies.Role",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="external_client_users",
        help_text=(
            "System role for external client users (e.g. External Client). "
            "Used when account_kind is external_client."
        ),
    )

    gender = models.CharField(max_length=20, blank=True, null=True, help_text="User's gender identity.")
    address = models.TextField(blank=True, null=True, help_text="User's residential or business address.")
    department = models.CharField(max_length=100, blank=True, null=True, help_text="Internal department name.")
    designation = models.CharField(max_length=100, null=True, blank=True, help_text="Internal job title.")
    status = models.CharField(max_length=20, default="active", help_text="Account status (active, suspended, etc).")
    referred_through = models.CharField(max_length=100, blank=True, null=True, help_text="How this user was referred to the platform.")
    document_id = models.IntegerField(blank=True, null=True, help_text="Foreign Key to user's identity document (if applicable).")
    links = models.JSONField(null=True, blank=True, help_text="Social or portfolio links.")

    profile_picture = CustomFileField(
        null=True, blank=True, upload_to="profile/profile_pic/"
    )
    cover_picture = CustomFileField(
        null=True, blank=True, upload_to="profile/cover_pic/"
    )

    # ------------------------------------------------------------------
    # OAuth Credentials for Email Sync
    # ------------------------------------------------------------------
    gmail_access_token = models.TextField(blank=True, null=True, help_text="OAuth Access Token for Gmail Sync")
    gmail_refresh_token = models.TextField(blank=True, null=True, help_text="OAuth Refresh Token for Gmail Sync")

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []

    objects = UserManager()
    all_objects = BaseUserManager()

    class Meta:
        db_table = "User"
        constraints = [
            models.UniqueConstraint(
                fields=["email"],
                condition=Q(is_active=True, email__isnull=False),
                name="uniq_active_user_email",
            ),
            models.UniqueConstraint(
                fields=["phone"],
                condition=Q(is_active=True, phone__isnull=False),
                name="uniq_active_user_phone",
            ),
        ]

    # ------------------------------------------------------------------
    # Validation
    # ------------------------------------------------------------------

    def clean(self):
        from django.core.exceptions import ValidationError

        from apps.companies.internal_roles import validate_internal_role_assignment

        super().clean()
        if not self.email and not self.phone:
            raise ValidationError("User must have either email or phone number.")
        validate_internal_role_assignment(role=self.internal_role)

        if self.account_kind == "external_client":
            if self.internal_role_id:
                raise ValidationError(
                    {"internal_role": "External client users cannot have an internal role."}
                )
            if not self.external_role_id:
                raise ValidationError(
                    {"external_role": "External client users require an external role."}
                )
            if self.external_role and self.external_role.company_id is not None:
                raise ValidationError(
                    {"external_role": "External role must be a system template (no company)."}
                )
        elif self.internal_role_id and self.external_role_id:
            raise ValidationError("Internal users cannot have both internal and external roles.")

    def save(self, *args, **kwargs):
        # Normalise empty strings to NULL so unique constraints stay sane.
        if self.email == "":
            self.email = None
        if self.phone == "":
            self.phone = None
        self.full_clean()
        return super().save(*args, **kwargs)

    # ------------------------------------------------------------------
    # Representation
    # ------------------------------------------------------------------

    def __str__(self) -> str:
        return self.email or self.phone or f"User#{self.pk}"
