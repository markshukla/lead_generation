"""
Account Service
===============
Handles account-deletion flows:
  - Soft deletion (mark inactive, anonymise PII)
  - Deletion reason recording
  - Verification via phone + password
  - Verification via email + password or Google token
"""

import logging
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.authentication.models import Session, User
from core.validations import CustomValidationError

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Soft Deletion
# ---------------------------------------------------------------------------

@transaction.atomic
def delete_user_account(user: User) -> dict:
    """
    Soft-delete a user account:
      - deactivate (is_active=False)
      - anonymise PII (email mangled, phone cleared, name reset)
      - terminate all active sessions

    The database row is retained for audit / referential integrity.
    """
    user.is_active = False
    # Mangle email so the address can be re-used for a new account.
    if user.email:
        user.email = f"deleted_{user.id}_{user.email}"
    user.phone = None
    user.first_name = "Deleted"
    user.last_name = "User"
    user.save()

    Session.objects.filter(user=user).update(end_time=timezone.now())
    return {"message": "Account deleted successfully."}


# ---------------------------------------------------------------------------
# Deletion Reason
# ---------------------------------------------------------------------------

def save_deletion_reason(user: User, reason: str, additional_feedback: str = "") -> dict:
    """
    Persist an account-deletion reason for analytics / product feedback.

    Currently logs to the application logger.
    Extend this method to write to a DeletionReason model if needed.
    """
    logger.info(
        "Account deletion reason — user=%s reason=%s feedback=%s",
        user.id,
        reason,
        additional_feedback,
    )
    return {"message": "Deletion reason recorded successfully."}


# ---------------------------------------------------------------------------
# Phone + Password verification
# ---------------------------------------------------------------------------

@transaction.atomic
def delete_account_with_phone_password(user: User) -> dict:
    """
    Confirm soft-deletion for a user who authenticated via phone + password.

    The caller (serializer) is responsible for verifying credentials before
    calling this function.
    """
    return delete_user_account(user)


# ---------------------------------------------------------------------------
# Email / Google verification
# ---------------------------------------------------------------------------

@transaction.atomic
def delete_account_with_email_google(
    user: User,
    method: str,
    google_token: str = None,
) -> dict:
    """
    Confirm soft-deletion for a user who authenticated via:
      - ``method='email_password'`` — credentials already verified by serializer
      - ``method='google'``         — Google token already verified by serializer

    The serializer validates credentials; this service only performs the deletion.
    """
    if method not in ("email_password", "google"):
        raise CustomValidationError({"message": f"Unknown verification method: {method}"})

    return delete_user_account(user)
