"""
Note Selectors
==============
Read/query helpers for Note.
"""

from django.db.models import QuerySet

from apps.notes.models import Note


def get_note_queryset(
    *,
    user,
    lead_id: str | None = None,
    candidate_id: str | None = None,
) -> QuerySet[Note]:
    """Return notes for the given user, optionally filtered by lead or candidate."""
    qs = (
        Note.objects.select_related("user", "lead", "candidate")
        .filter(user=user)
        .order_by("-created_at")
    )
    if lead_id:
        qs = qs.filter(lead_id=lead_id)
    if candidate_id:
        qs = qs.filter(candidate_id=candidate_id)
    return qs
