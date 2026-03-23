"""
Candidate Selectors
===================
Read/query helpers for Candidate.
"""

from django.db.models import Count, OuterRef, Q, QuerySet, Subquery

from apps.candidates.models import Candidate
from apps.event_calendar.models import CalendarEvent


def get_candidate_queryset(*, user=None) -> QuerySet[Candidate]:
    """Return the base candidate queryset visible to the given user."""
    next_event_start = (
        CalendarEvent.objects.filter(candidate_id=OuterRef("pk"))
        .order_by("start_at")
        .values("start_at")[:1]
    )
    qs = (
        Candidate.objects.select_related("user", "linkedin_raw_data")
        .annotate(
            calendar_events_count=Count("calendar_events"),
            next_interview_start_at=Subquery(next_event_start),
        )
        .order_by("-created_at")
    )
    if user and not (user.is_staff or user.is_superuser):
        qs = qs.filter(Q(user=user) | Q(user__isnull=True))
    return qs


def get_candidate_or_none(*, pk: int) -> Candidate | None:
    """Return a candidate by primary key or None."""
    try:
        return Candidate.objects.get(pk=pk)
    except Candidate.DoesNotExist:
        return None


def candidate_primary_email_exists(*, email: str, exclude_pk: int | None = None) -> bool:
    """Return True when another active candidate already uses the email."""
    qs = Candidate.objects.filter(primary_email__iexact=email)
    if exclude_pk is not None:
        qs = qs.exclude(pk=exclude_pk)
    return qs.exists()
