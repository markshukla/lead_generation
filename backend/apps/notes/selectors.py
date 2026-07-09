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
    job_description_id: str | None = None,
    lead_ids: list[str] | None = None,
    candidate_ids: list[str] | None = None,
    job_description_ids: list[str] | None = None,
) -> QuerySet[Note]:
    """Return notes for the given user, optionally filtered by lead, candidate, or job."""
    qs = (
        Note.objects.select_related("user", "lead", "candidate", "job_description")
        .filter(user=user)
        .order_by("-created_at")
    )
    if lead_id:
        qs = qs.filter(lead_id=lead_id)
    elif lead_ids:
        qs = qs.filter(lead_id__in=lead_ids)
    if candidate_id:
        qs = qs.filter(candidate_id=candidate_id)
    elif candidate_ids:
        qs = qs.filter(candidate_id__in=candidate_ids)
    if job_description_id:
        qs = qs.filter(job_description_id=job_description_id)
    elif job_description_ids:
        qs = qs.filter(job_description_id__in=job_description_ids)
    return qs
