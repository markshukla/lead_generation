from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models
from django.db.models import Q

from apps.authentication.manager import UserManager
from core.enums import LoginMethodTypeChoice, UserRoleChoice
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
        help_text="Phone number in E.164 format, e.g. +919876543210.",
    )

    role = models.CharField(
        max_length=20,
        choices=UserRoleChoice.choices,
        default=UserRoleChoice.RECRUITER,
        db_index=True,
        help_text="System-level access role (e.g. Admin, Recruiter).",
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

        super().clean()
        if not self.email and not self.phone:
            raise ValidationError("User must have either email or phone number.")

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
