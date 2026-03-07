from datetime import timedelta

from django.db import models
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
      1. OTP generated   → record created / updated, is_verified=False
      2. OTP verified    → is_verified=True, temp_token issued
      3. Token consumed  → record deleted (or temp_token cleared)
    """

    email = models.EmailField(unique=True, null=True, blank=True, help_text="Email being verified.")
    phone = models.CharField(max_length=20, unique=True, null=True, blank=True, help_text="Phone number being verified.")

    otp = models.CharField(max_length=6, help_text="The 6-digit One Time Password sent to the user.")
    otp_expiry = models.DateTimeField(default=get_otp_expiry, help_text="When this specific OTP expires.")
    is_verified = models.BooleanField(default=False, help_text="Whether the user successfully entered the OTP.")

    # Temporary token issued after OTP verification — used as a one-time secret
    # that the client must present in the next step (register / reset / update).
    temp_token = models.CharField(max_length=128, null=True, blank=True, help_text="Short-lived token granted after successful OTP check.")
    temp_token_expiry = models.DateTimeField(null=True, blank=True, help_text="When the temporary token expires.")

    class Meta:
        db_table = "EmailPhoneVerification"

    # ------------------------------------------------------------------
    # Business logic helpers
    # ------------------------------------------------------------------

    def is_otp_valid(self, otp: str) -> bool:
        """Return True if `otp` matches and has not expired."""
        return self.otp == otp and self.otp_expiry > timezone.now()

    def is_temp_token_valid(self, token: str) -> bool:
        """Return True if `token` matches and has not expired."""
        return (
            self.temp_token is not None
            and self.temp_token == token
            and self.temp_token_expiry is not None
            and self.temp_token_expiry > timezone.now()
        )

    def __str__(self) -> str:
        identifier = self.email or self.phone or "unknown"
        return f"Verification({identifier})"
