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

from apps.authentication import selectors as auth_selectors
from apps.authentication.helpers import handle_file_field_update
from apps.authentication.models import User
from core.validations import CustomValidationError

INVALID_OR_EXPIRED_TOKEN = "Invalid or expired token."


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
      - invalidates the verification record
      - invalidates all active sessions
    """
    if not email and not phone:
        raise CustomValidationError({"message": "Either email or phone is required."})
    if email and phone:
        raise CustomValidationError({"message": "Provide only one of email or phone."})

    verification = auth_selectors.get_verification_by_temp_token(
        token=token,
        email=email,
        phone=phone,
        require_lookup=True,
    )
    if verification is None:
        raise CustomValidationError({"message": INVALID_OR_EXPIRED_TOKEN})

    user = auth_selectors.get_user_by_lookup(email=email, phone=phone)
    if user is None:
        raise CustomValidationError({"message": "User not found."})

    user.set_password(new_password)
    user.save(update_fields=["password"])

    # Invalidate verification record + all active sessions.
    verification.mark_consumed(reason="password_reset_completed")
    auth_selectors.get_active_sessions_queryset(user=user).update(end_time=timezone.now())

    return {"message": "Password reset successfully."}


# ---------------------------------------------------------------------------
# Contact Update (email / phone) — 3-step flow
# ---------------------------------------------------------------------------

@transaction.atomic
def update_email_with_token(user: User, token: str, new_email: str) -> dict:
    """
    Step 3 of the contact-update flow: consume the temp_token and update email.
    """
    verification = auth_selectors.get_verification_by_temp_token(token=token)
    if verification is None:
        raise CustomValidationError({"message": INVALID_OR_EXPIRED_TOKEN})

    if verification.email != new_email:
        raise CustomValidationError({"message": "Token does not match the provided email."})

    if auth_selectors.user_email_exists(email=new_email, exclude_user_id=user.id):
        raise CustomValidationError({"message": "Email already in use."})

    user.email = new_email
    user.save(update_fields=["email"])
    verification.mark_consumed(reason="email_updated")

    return {"message": "Email updated successfully.", "email": user.email}


@transaction.atomic
def update_phone_with_token(user: User, token: str, new_phone: str) -> dict:
    """
    Step 3 of the contact-update flow: consume the temp_token and update phone.
    """
    verification = auth_selectors.get_verification_by_temp_token(token=token)
    if verification is None:
        raise CustomValidationError({"message": INVALID_OR_EXPIRED_TOKEN})

    if verification.phone != new_phone:
        raise CustomValidationError({"message": "Token does not match the provided phone."})

    if auth_selectors.user_phone_exists(phone=new_phone, exclude_user_id=user.id):
        raise CustomValidationError({"message": "Phone already in use."})

    user.phone = new_phone
    user.save(update_fields=["phone"])
    verification.mark_consumed(reason="phone_updated")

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
    auth_selectors.get_active_sessions_queryset(user=user).update(end_time=timezone.now())
    return {"message": "Password updated successfully."}


def _user_payload(user: User, request=None) -> dict:
    profile_picture_url = None
    if getattr(user, "profile_picture", None):
        profile_picture_url = (
            request.build_absolute_uri(user.profile_picture.url)
            if request else user.profile_picture.url
        )
    return {
        "id": user.id,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "email": user.email if user.email and user.email.strip() else None,
        "phone": user.phone if user.phone and user.phone.strip() else None,
        "profile_picture": profile_picture_url,
    }


@transaction.atomic
def update_user_name(*, user: User, first_name: str | None, last_name: str | None, request=None) -> dict:
    """Update the user's display name."""
    if first_name is not None:
        user.first_name = first_name
    if last_name is not None:
        user.last_name = last_name
    user.save(update_fields=["first_name", "last_name"])
    return {"message": "Name updated successfully.", "user": _user_payload(user, request=request)}


@transaction.atomic
def update_profile_picture(*, user: User, profile_picture, request=None) -> dict:
    """Update the user's profile picture."""
    validated = {"profile_picture": profile_picture}
    handle_file_field_update(user, "profile_picture", validated)
    user.save(update_fields=["profile_picture"])
    return {
        "message": "Profile picture updated successfully.",
        "user": _user_payload(user, request=request),
    }
