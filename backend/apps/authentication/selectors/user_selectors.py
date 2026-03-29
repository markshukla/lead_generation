"""
User Selectors
==============
Read/query helpers for authentication User lookups.
"""

from apps.authentication.models import User


def get_user_by_email_or_phone(*, email: str | None = None, phone: str | None = None) -> User | None:
    """Return a user by email or phone."""
    if email:
        return User.objects.filter(email=email).first()
    if phone:
        return User.objects.filter(phone=phone).first()
    return None


def get_user_by_email(*, email: str) -> User | None:
    """Return a user by email."""
    return User.objects.filter(email=email).first()


def get_user_by_lookup(*, email: str | None = None, phone: str | None = None) -> User | None:
    """Return a user by the provided identity fields."""
    lookup = {"email": email} if email else {"phone": phone}
    return User.objects.filter(**lookup).first()


def get_user_by_id(*, user_id: int) -> User | None:
    """Return a user by primary key."""
    return User.objects.filter(pk=user_id).first()


def user_email_exists(*, email: str, exclude_user_id: int | None = None) -> bool:
    """Return True when another user already uses the email."""
    qs = User.objects.filter(email=email)
    if exclude_user_id is not None:
        qs = qs.exclude(id=exclude_user_id)
    return qs.exists()


def user_phone_exists(*, phone: str, exclude_user_id: int | None = None) -> bool:
    """Return True when another user already uses the phone."""
    qs = User.objects.filter(phone=phone)
    if exclude_user_id is not None:
        qs = qs.exclude(id=exclude_user_id)
    return qs.exists()
