"""
Authentication Service
======================
Handles JWT token issuance, session creation, and session lifecycle.
"""

import logging
from datetime import timedelta

from django.contrib.auth.models import update_last_login
from django.db import transaction
from django.utils import timezone
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import RefreshToken

from apps.authentication import selectors as auth_selectors
from apps.authentication.models import Session, User
from apps.authentication.role_display import resolve_membership_role_name
from apps.companies.login_payload import (
    build_client_organizations_payload,
    build_companies_login_payload,
)
from apps.companies.external_roles import resolve_external_role
from core.validations import CustomValidationError

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Login / Token
# ---------------------------------------------------------------------------

class UserLoginService:
    """
    Issues JWT tokens and returns user data on successful authentication.

    Usage::

        data = UserLoginService(user).authenticate()
        # data → {"refresh": "...", "access": "...", "user": {...}}

    Extend ``get_user_data`` to include additional fields without touching
    the authentication flow.
    """

    token_class = RefreshToken

    def __init__(self, user: User):
        self.user = user

    def get_user_data(self) -> dict:
        """Return the user payload embedded in login responses."""
        companies_data = build_companies_login_payload(user=self.user)

        role_label = resolve_membership_role_name(user=self.user)
        if self.user.account_kind == "external_client":
            ext = resolve_external_role(self.user)
            role_label = ext.name if ext else role_label

        return {
            "id": self.user.id,
            "first_name": self.user.first_name,
            "last_name": self.user.last_name,
            "email": self.user.email,
            "phone": self.user.phone,
            "account_kind": self.user.account_kind,
            "role": role_label,
            "legacy_user_role": self.user.role,
            "is_superuser": self.user.is_superuser,
            "is_staff": self.user.is_staff,
            "companies": companies_data,
            "client_organizations": build_client_organizations_payload(user=self.user),
        }

    def get_token_data(self) -> dict:
        refresh = self.token_class.for_user(self.user)
        return {
            "refresh": str(refresh),
            "access": str(refresh.access_token),
        }

    def authenticate(self) -> dict:
        data = {**self.get_token_data(), "user": self.get_user_data()}
        if api_settings.UPDATE_LAST_LOGIN:
            update_last_login(None, self.user)
        return data


def login_with_password(*, email: str | None, phone: str | None, password: str, request) -> dict:
    """Authenticate a user via email/phone and create a session."""
    user = auth_selectors.get_user_by_email_or_phone(email=email, phone=phone)
    if user is None or not user.check_password(password):
        raise CustomValidationError({"message": "Invalid login credentials."})

    data = UserLoginService(user).authenticate()
    save_session(request, user, login_method=1)
    return data


@transaction.atomic
def get_or_create_sso_user(*, email: str, request, login_method: int) -> User:
    """
    Return the SSO user for an email, creating one when needed.

    New SSO-only users start with an unusable password. This keeps SSO onboarding
    simple while still allowing email/password login later through the existing
    password setup/reset flow.
    """
    user = auth_selectors.get_user_by_email(email=email)
    if user is None:
        user = User.objects.create_user(email=email)
    save_session(request, user, login_method=login_method)
    return user


# ---------------------------------------------------------------------------
# Session Management
# ---------------------------------------------------------------------------

@transaction.atomic
def save_session(request, user: User, login_method: int = 1) -> Session:
    """
    Create a new session record from the incoming request.

    Client metadata (browser, device, location, etc.) is read from
    ``request.data`` — send whatever is available; all fields are optional.
    """
    return Session.objects.create(
        user=user,
        start_time=timezone.now(),
        remote_address=request.META.get("REMOTE_ADDR"),
        login_method_id=login_method,
        browser_info=request.data.get("browserInfo"),
        ip_address=request.data.get("ipAddress"),
        os_info=request.data.get("osInfo"),
        timezone=request.data.get("timezone"),
        location=request.data.get("location"),
        device_id=request.data.get("deviceId"),
    )


@transaction.atomic
def terminate_user_sessions(*, user: User) -> int:
    """Terminate all active sessions for a user."""
    return auth_selectors.get_active_sessions_queryset(user=user).update(
        end_time=timezone.now()
    )


@transaction.atomic
def logout_user(*, user: User, refresh: str | None = None) -> dict:
    """Terminate active sessions and blacklist the refresh token."""
    terminate_user_sessions(user=user)
    if refresh:
        try:
            RefreshToken(refresh).blacklist()
        except Exception as exc:
            logger.warning("Failed to blacklist refresh token on logout: %s", exc)
            raise CustomValidationError({"message": "Invalid or expired refresh token."})
    return {"message": "Logged out successfully."}


@transaction.atomic
def extend_session_end_time(user_id: int, hours: int = 1) -> None:
    """
    Extend the most recent session's end_time by `hours`.

    Called on every token refresh so active users are not logged out.
    """
    session = auth_selectors.get_latest_session(user_id=user_id)
    if session:
        session.end_time = timezone.now() + timedelta(hours=hours)
        session.save(update_fields=["end_time"])
