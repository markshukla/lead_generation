"""
Verification Selectors
======================
Read/query helpers for EmailPhoneVerification.
"""

from django.utils import timezone

from apps.authentication.models import EmailPhoneVerification


def get_verification_by_lookup(*, email: str | None = None, phone: str | None = None) -> EmailPhoneVerification | None:
    """Return a verification record by email or phone."""
    lookup = {"email": email} if email else {"phone": phone}
    return EmailPhoneVerification.objects.filter(is_active=True, **lookup).first()


def get_verification_by_temp_token(
    *,
    token: str,
    email: str | None = None,
    phone: str | None = None,
    require_lookup: bool = False,
) -> EmailPhoneVerification | None:
    """Return a non-expired verification record by temp token and optional identity."""
    lookup: dict[str, object] = {
        "is_active": True,
        "temp_token": token,
        "temp_token_expiry__gte": timezone.now(),
    }
    if email:
        lookup["email"] = email
    if phone:
        lookup["phone"] = phone
    if require_lookup and not (email or phone):
        return None
    return EmailPhoneVerification.objects.filter(**lookup).first()
