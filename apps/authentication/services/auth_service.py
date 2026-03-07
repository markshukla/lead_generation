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

from apps.authentication.models import Session, User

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
        from apps.companies.models import CompanyMember
        
        # Fetch active companies for this user
        members = CompanyMember.objects.filter(
            user=self.user,
            is_active=True,
            company__is_active=True
        ).select_related('company', 'role')
        
        companies_data = [
            {
                "id": str(m.company.id),
                "name": m.company.name,
                "domain": m.company.domain,
                "role": m.role.name,
            }
            for m in members
        ]

        return {
            "id": self.user.id,
            "first_name": self.user.first_name,
            "last_name": self.user.last_name,
            "email": self.user.email,
            "phone": self.user.phone,
            "role": self.user.role,
            "companies": companies_data,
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
def extend_session_end_time(user_id: int, hours: int = 1) -> None:
    """
    Extend the most recent session's end_time by `hours`.

    Called on every token refresh so active users are not logged out.
    """
    session = Session.objects.filter(user_id=user_id).order_by("-start_time").first()
    if session:
        session.end_time = timezone.now() + timedelta(hours=hours)
        session.save(update_fields=["end_time"])
