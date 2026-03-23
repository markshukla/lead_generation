"""
Session Selectors
=================
Read/query helpers for authentication Session.
"""

from django.db.models import Min, QuerySet
from django.utils import timezone

from apps.authentication.models import Session


def get_session_queryset_for_user(*, user_id: int) -> QuerySet[Session]:
    """Return sessions for a user ordered by newest first."""
    return Session.objects.select_related("user").filter(user_id=user_id).order_by("-start_time")


def get_active_sessions_queryset(*, user) -> QuerySet[Session]:
    """Return active sessions for a user."""
    return Session.objects.filter(user=user, end_time__gte=timezone.now())


def get_latest_session(*, user_id: int) -> Session | None:
    """Return the latest session for a user."""
    return Session.objects.filter(user_id=user_id).order_by("-start_time").first()


def get_distinct_device_count(*, user_id: int) -> int:
    """Return number of distinct non-null devices used by the user."""
    return (
        Session.objects.filter(user_id=user_id, device_id__isnull=False)
        .values("device_id")
        .distinct()
        .count()
    )


def get_first_login(*, user_id: int):
    """Return the earliest session start time for the user."""
    return Session.objects.filter(user_id=user_id).aggregate(first_login=Min("start_time"))["first_login"]
