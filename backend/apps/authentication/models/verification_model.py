from datetime import timedelta

from django.db import models
from django.db.models import Q
from django.utils import timezone


# ---------------------------------------------------------------------------
# Default helper — must live at module level so Django migrations can serialise it.
# ---------------------------------------------------------------------------

def get_otp_expiry():
    """Returns a timezone-aware datetime 5 minutes from now."""
    return timezone.now() + timedelta(minutes=5)


class EmailPhoneVerification(models.Model):
    """
    Short-lived record used for OTP-based verification flows:
      - Registration (email / phone)
      - Password reset
      - Contact update (change email / phone)

    Lifecycle:
      1. OTP generated   → new active record created, older active rows invalidated
      2. OTP verified    → is_verified=True, temp_token issued
      3. Token consumed  → record retained, marked inactive/consumed
    """

    email = models.EmailField(null=True, blank=True, help_text="Email being verified.")
    phone = models.CharField(max_length=20, null=True, blank=True, help_text="Phone number being verified.")

    otp = models.CharField(max_length=6, help_text="The 6-digit One Time Password sent to the user.")
    otp_expiry = models.DateTimeField(default=get_otp_expiry, help_text="When this specific OTP expires.")
    is_verified = models.BooleanField(default=False, help_text="Whether the user successfully entered the OTP.")
    is_active = models.BooleanField(default=True, db_index=True, help_text="Whether this verification record is the current active one.")
    invalidated_at = models.DateTimeField(null=True, blank=True, help_text="When this verification record was invalidated or superseded.")
    invalidation_reason = models.CharField(max_length=64, blank=True, default="", help_text="Why this verification record was invalidated.")
    consumed_at = models.DateTimeField(null=True, blank=True, help_text="When this verification record's temp token was consumed.")
    created_at = models.DateTimeField(auto_now_add=True, help_text="When this verification record was created.")
    updated_at = models.DateTimeField(auto_now=True, help_text="When this verification record was last updated.")

    # Temporary token issued after OTP verification — used as a one-time secret
    # that the client must present in the next step (register / reset / update).
    temp_token = models.CharField(max_length=128, null=True, blank=True, help_text="Short-lived token granted after successful OTP check.")
    temp_token_expiry = models.DateTimeField(null=True, blank=True, help_text="When the temporary token expires.")

    class Meta:
        db_table = "EmailPhoneVerification"
        constraints = [
            models.UniqueConstraint(
                fields=["email"],
                condition=Q(is_active=True, email__isnull=False),
                name="uniq_active_verification_email",
            ),
            models.UniqueConstraint(
                fields=["phone"],
                condition=Q(is_active=True, phone__isnull=False),
                name="uniq_active_verification_phone",
            ),
        ]

    # ------------------------------------------------------------------
    # Business logic helpers
    # ------------------------------------------------------------------

    def is_otp_valid(self, otp: str) -> bool:
        """Return True if `otp` matches and has not expired."""
        return self.is_active and self.otp == otp and self.otp_expiry > timezone.now()

    def is_temp_token_valid(self, token: str) -> bool:
        """Return True if `token` matches and has not expired."""
        return (
            self.is_active
            and
            self.temp_token is not None
            and self.temp_token == token
            and self.temp_token_expiry is not None
            and self.temp_token_expiry > timezone.now()
        )

    def mark_invalidated(self, *, reason: str) -> None:
        """Invalidate this record while retaining it for verification history."""
        now = timezone.now()
        self.is_active = False
        self.invalidated_at = now
        self.invalidation_reason = reason[:64]
        self.temp_token = None
        self.temp_token_expiry = None
        self.save(
            update_fields=[
                "is_active",
                "invalidated_at",
                "invalidation_reason",
                "temp_token",
                "temp_token_expiry",
                "updated_at",
            ]
        )

    def mark_consumed(self, *, reason: str) -> None:
        """Invalidate this record after successful token consumption."""
        now = timezone.now()
        self.is_active = False
        self.invalidated_at = now
        self.invalidation_reason = reason[:64]
        self.consumed_at = now
        self.temp_token = None
        self.temp_token_expiry = None
        self.save(
            update_fields=[
                "is_active",
                "invalidated_at",
                "invalidation_reason",
                "consumed_at",
                "temp_token",
                "temp_token_expiry",
                "updated_at",
            ]
        )

    def __str__(self) -> str:
        identifier = self.email or self.phone or "unknown"
        return f"Verification({identifier})"
