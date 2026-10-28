"""
Job activity timestamps
=======================
Bump ``job_descriptions.updated_at`` when job-scoped pipeline activity occurs
(e.g. shortlist changes) without a full job edit.
"""

from __future__ import annotations

from typing import Optional

from django.utils import timezone

from apps.jobs.models import JobDescription


def touch_job_updated_at(job_id: int) -> bool:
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
    """Touch only when the job is visible to the user (permission parity with shortlist APIs)."""
    from apps.jobs import selectors as job_selectors

    visible = (
        job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
        .filter(pk=job_id)
        .exists()
    )
    if not visible:
        return False
    return touch_job_updated_at(job_id)
