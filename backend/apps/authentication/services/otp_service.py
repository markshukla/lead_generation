"""
OTP Service
===========
Generates and verifies OTPs for:
  - Email & phone verification (registration)
  - Password reset
  - Contact update (change email / phone)
"""

import os
import random
import secrets
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.authentication import selectors as auth_selectors
from apps.authentication.models import EmailPhoneVerification
from core.mail import send_mail_func
from core.sms import send_sms_func
from core.validations import CustomValidationError

OTP_SENT_SUCCESSFULLY = "OTP sent successfully."


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------

def _generate_otp() -> str:
    """Return a 6-digit numeric OTP."""
    return str(random.randint(100_000, 999_999))


def _otp_expiry(minutes: int = 10):
    return timezone.now() + timedelta(minutes=minutes)


def _invalidate_active_verifications(*, email: str | None = None, phone: str | None = None, reason: str) -> None:
    filters: dict[str, object] = {"is_active": True}
    if email:
        filters["email"] = email
    if phone:
        filters["phone"] = phone
    if len(filters) == 1:
        return

    now = timezone.now()
    EmailPhoneVerification.objects.filter(**filters).update(
        is_active=False,
        invalidated_at=now,
        invalidation_reason=reason[:64],
        temp_token=None,
        temp_token_expiry=None,
        updated_at=now,
    )


def _create_verification_record(
    *,
    email: str | None = None,
    phone: str | None = None,
    otp: str,
    expiry,
) -> EmailPhoneVerification:
    return EmailPhoneVerification.objects.create(
        email=email,
        phone=phone,
        otp=otp,
        otp_expiry=expiry,
        is_verified=False,
        temp_token=None,
        temp_token_expiry=None,
        is_active=True,
        invalidated_at=None,
        invalidation_reason="",
        consumed_at=None,
    )


def _get_otp_email_template() -> str:
    return os.path.join(settings.BASE_DIR, "core", "templates", "otp.html")


# ---------------------------------------------------------------------------
# OTP Generation
# ---------------------------------------------------------------------------

@transaction.atomic
def generate_email_otp(email: str) -> dict:
    """
    Generate and send a 6-digit OTP to `email`.

    Creates or updates the EmailPhoneVerification record.
    """
    otp = _generate_otp()
    expiry = _otp_expiry(minutes=10)

    _invalidate_active_verifications(email=email, reason="superseded_by_resend")
    _create_verification_record(email=email, otp=otp, expiry=expiry)

    send_mail_func(
        to=[email],
        subject="Your OTP",
        template=_get_otp_email_template(),
        otp=otp,
    )
    return {"message": OTP_SENT_SUCCESSFULLY}


@transaction.atomic
def generate_phone_otp(phone: str) -> dict:
    """
    Generate and send a 6-digit OTP to `phone` via SMS.
    """
    otp = _generate_otp()
    expiry = _otp_expiry(minutes=10)

    _invalidate_active_verifications(phone=phone, reason="superseded_by_resend")
    _create_verification_record(phone=phone, otp=otp, expiry=expiry)

    send_sms_func(phone_number=phone, body=f"Your OTP is {otp}")
    return {"message": OTP_SENT_SUCCESSFULLY}


# ---------------------------------------------------------------------------
# OTP Verification
# ---------------------------------------------------------------------------

@transaction.atomic
def verify_email_or_phone_otp(*, otp: str, email: str = None, phone: str = None) -> dict:
    """
    Verify `otp` for the given email or phone.

    On success:
      - marks the record as verified
      - issues a short-lived temp_token (10 min) for the next step
      - returns ``{"message": "...", "token": "<temp_token>"}``
    """
    if not email and not phone:
        raise CustomValidationError({"message": "Email or phone must be provided."})

    verification = auth_selectors.get_verification_by_lookup(email=email, phone=phone)
    if verification is None:
        raise CustomValidationError({"message": "No verification record found."})

    if not verification.is_otp_valid(otp):
        raise CustomValidationError({"message": "Invalid or expired OTP."})

    verification.is_verified = True
    verification.temp_token = secrets.token_urlsafe(32)
    verification.temp_token_expiry = timezone.now() + timedelta(minutes=10)
    verification.save(update_fields=["is_verified", "temp_token", "temp_token_expiry"])

    return {"message": "OTP verified successfully.", "token": verification.temp_token}


# ---------------------------------------------------------------------------
# Registration Token Validation
# ---------------------------------------------------------------------------

@transaction.atomic
def validate_and_register_user(validated_data: dict, token: str) -> dict:
    """
    Validate the temp_token issued after OTP verification before creating the user.

    Clears the temp_token on success to make it single-use.
    """
    email = validated_data.get("email")
    phone = validated_data.get("phone")

    if not email and not phone:
        raise CustomValidationError({"message": "Either email or phone is required."})

    verification = auth_selectors.get_verification_by_temp_token(
        token=token,
        email=email,
        phone=phone,
        require_lookup=True,
    )
    if verification is None:
        raise CustomValidationError({"message": "Invalid or expired token."})

    if not verification.is_verified:
        raise CustomValidationError({"message": "OTP not verified."})

    # Invalidate token after use (single-use).
    verification.mark_consumed(reason="registration_completed")

    return {"message": "Verification successful."}


# ---------------------------------------------------------------------------
# Password Reset OTP
# ---------------------------------------------------------------------------

@transaction.atomic
def send_password_reset_otp(email: str = None, phone: str = None) -> dict:
    """
    Send a password-reset OTP to `email` or `phone`.

    The OTP expires in 5 minutes (stricter than registration OTPs).
    """
    if not email and not phone:
        raise CustomValidationError({"message": "Either email or phone is required."})
    if email and phone:
        raise CustomValidationError({"message": "Provide only one of email or phone."})

    otp = _generate_otp()
    expiry = _otp_expiry(minutes=5)

    _invalidate_active_verifications(
        email=email,
        phone=phone,
        reason="password_reset_resend",
    )
    _create_verification_record(email=email, phone=phone, otp=otp, expiry=expiry)

    if email:
        send_mail_func(
            to=[email],
            subject="Password Reset OTP",
            template=_get_otp_email_template(),
            otp=otp,
        )
    else:
        send_sms_func(phone_number=phone, body=f"Your password reset OTP is {otp}")

    return {"message": OTP_SENT_SUCCESSFULLY}
