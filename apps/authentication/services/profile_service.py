"""
Profile Service
===============
Handles authenticated user profile updates:
  - Contact update (email / phone) via temp-token flow
  - Password update (authenticated)
  - Password reset (via token)
"""

from django.db import transaction
from django.utils import timezone

from apps.authentication.models import EmailPhoneVerification, Session, User
from core.validations import CustomValidationError


# ---------------------------------------------------------------------------
# Password Reset (unauthenticated, via temp-token)
# ---------------------------------------------------------------------------

@transaction.atomic
def reset_password(*, token: str, new_password: str, email: str = None, phone: str = None) -> dict:
    """
    Reset password for the user identified by `email` or `phone` after
    verifying the OTP temp_token.

    On success:
      - updates the user's password
      - deletes the verification record
      - invalidates all active sessions
    """
    if not email and not phone:
        raise CustomValidationError({"message": "Either email or phone is required."})
    if email and phone:
        raise CustomValidationError({"message": "Provide only one of email or phone."})

    lookup = {"email": email} if email else {"phone": phone}

    try:
        verification = EmailPhoneVerification.objects.get(
            temp_token=token,
            temp_token_expiry__gte=timezone.now(),
            **lookup,
        )
    except EmailPhoneVerification.DoesNotExist:
        raise CustomValidationError({"message": "Invalid or expired token."})

    try:
        user = User.objects.get(**lookup)
    except User.DoesNotExist:
        raise CustomValidationError({"message": "User not found."})

    user.set_password(new_password)
    user.save(update_fields=["password"])

    # Invalidate verification record + all active sessions.
    verification.delete()
    Session.objects.filter(user=user, end_time__gte=timezone.now()).update(
        end_time=timezone.now()
    )

    return {"message": "Password reset successfully."}


# ---------------------------------------------------------------------------
# Contact Update (email / phone) — 3-step flow
# ---------------------------------------------------------------------------

@transaction.atomic
def update_email_with_token(user: User, token: str, new_email: str) -> dict:
    """
    Step 3 of the contact-update flow: consume the temp_token and update email.
    """
    try:
        verification = EmailPhoneVerification.objects.get(
            temp_token=token,
            temp_token_expiry__gte=timezone.now(),
        )
    except EmailPhoneVerification.DoesNotExist:
        raise CustomValidationError({"message": "Invalid or expired token."})

    if verification.email != new_email:
        raise CustomValidationError({"message": "Token does not match the provided email."})

    if User.objects.filter(email=new_email).exclude(id=user.id).exists():
        raise CustomValidationError({"message": "Email already in use."})

    user.email = new_email
    user.save(update_fields=["email"])
    verification.delete()

    return {"message": "Email updated successfully.", "email": user.email}


@transaction.atomic
def update_phone_with_token(user: User, token: str, new_phone: str) -> dict:
    """
    Step 3 of the contact-update flow: consume the temp_token and update phone.
    """
    try:
        verification = EmailPhoneVerification.objects.get(
            temp_token=token,
            temp_token_expiry__gte=timezone.now(),
        )
    except EmailPhoneVerification.DoesNotExist:
        raise CustomValidationError({"message": "Invalid or expired token."})

    if verification.phone != new_phone:
        raise CustomValidationError({"message": "Token does not match the provided phone."})

    if User.objects.filter(phone=new_phone).exclude(id=user.id).exists():
        raise CustomValidationError({"message": "Phone already in use."})

    user.phone = new_phone
    user.save(update_fields=["phone"])
    verification.delete()

    return {"message": "Phone updated successfully.", "phone": user.phone}


# ---------------------------------------------------------------------------
# Password Update (authenticated)
# ---------------------------------------------------------------------------

@transaction.atomic
def update_user_password(user: User, new_password: str) -> dict:
    """
    Change password for an authenticated user.

    Terminates all active sessions so re-login is required on other devices.
    """
    user.set_password(new_password)
    user.save(update_fields=["password"])
    Session.objects.filter(user=user, end_time__gte=timezone.now()).update(
        end_time=timezone.now()
    )
    return {"message": "Password updated successfully."}
