"""
Job activity timestamps
=======================
- ``updated_at``: job row metadata edits (``auto_now`` on save and explicit touch helpers).
- ``last_activity_at``: job-scoped recruitment / pipeline activity (sorting, grouping).
"""

from __future__ import annotations

from typing import Iterable, Optional

from django.utils import timezone

from apps.jobs.models import JobDescription


def touch_job_updated_at(job_id: int | None) -> bool:
    """Set ``updated_at`` to now for the given job row. Returns True if a row was updated."""
    if not job_id:
        return False
    return JobDescription.objects.filter(pk=job_id).update(updated_at=timezone.now()) > 0


def touch_job_updated_at_for_user(
    job_id: int,
    *,
    user,
    company_id: Optional[str] = None,
) -> bool:
    """Touch ``updated_at`` only when the job is visible to the user."""
    from apps.jobs import selectors as job_selectors

    visible = (
        job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
        .filter(pk=job_id)
        .exists()
    )
    if not visible:
        return False
    return touch_job_updated_at(job_id)


def touch_job_last_activity(job_id: int | None) -> bool:
    """Set ``last_activity_at`` to now for the given job row. Returns True if a row was updated."""
    if not job_id:
        return False
    now = timezone.now()
    return JobDescription.objects.filter(pk=job_id).update(last_activity_at=now) > 0


def touch_jobs_last_activity(job_ids: Iterable[int]) -> int:
    """Bump activity for multiple jobs; returns count of rows updated."""
    ids = {int(jid) for jid in job_ids if jid}
    if not ids:
        return 0
    now = timezone.now()
    return JobDescription.objects.filter(pk__in=ids).update(last_activity_at=now)


def touch_job_last_activity_for_user(
    job_id: int,
    *,
    user,
    company_id: Optional[str] = None,
) -> bool:
    """Touch ``last_activity_at`` only when the job is visible to the user."""
    from apps.jobs import selectors as job_selectors

    visible = (
        job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
        .filter(pk=job_id)
        .exists()
    )
    if not visible:
        return False
    return touch_job_last_activity(job_id)


def job_company_group_key(*, company_name: str | None, lead_id: int | None, job_id: int) -> str:
    """Match frontend ``jobCompanyKey`` for grouped list responses."""
    name = (company_name or "").strip()
    if name:
        return name
    if lead_id is not None:
        return f"Company {lead_id}"
    return f"Company {job_id}"
