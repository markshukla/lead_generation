"""
Job-update ATS refresh — change detection and orchestration.

Job services call into this module; scoring and persistence stay in manager.py.
"""

from __future__ import annotations

import json
from typing import Any

from apps.candidates.ats.config import JOB_ATS_REFRESH_FIELDS
from apps.candidates.ats.manager import refresh_active_job_link_scores_for_job as _refresh_links
from apps.jobs.models import JobDescription


def _normalize_ats_field_value(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, list):
        return sorted(str(item) for item in value)
    if isinstance(value, dict):
        return value
    return value


def ats_field_values_equal(old: Any, new: Any) -> bool:
    """Compare two values for an ATS-relevant job field."""
    if old == new:
        return True
    normalized_old = _normalize_ats_field_value(old)
    normalized_new = _normalize_ats_field_value(new)
    if normalized_old == normalized_new:
        return True
    try:
        return json.dumps(normalized_old, sort_keys=True, default=str) == json.dumps(
            normalized_new, sort_keys=True, default=str
        )
    except (TypeError, ValueError):
        return False


def job_update_affects_ats_scoring(
    instance: JobDescription,
    validated_data: dict,
) -> bool:
    """
    Return True when ``validated_data`` changes any job field that influences
    persisted job-match ATS scores.
    """
    for field in JOB_ATS_REFRESH_FIELDS:
        if field not in validated_data:
            continue
        if not ats_field_values_equal(getattr(instance, field), validated_data[field]):
            return True
    return False


def refresh_active_job_link_scores_for_job(
    *,
    job: JobDescription | None = None,
    job_id: int | None = None,
    trigger: str = "job_update",
) -> int:
    """
    Recompute persisted ATS scores for all active, non-withdrawn links on a job.

    Accepts ``job`` or ``job_id`` so this entry point can later be invoked from
    a background worker with only the primary key.
    """
    if job is None:
        if job_id is None:
            raise ValueError("Either job or job_id must be provided.")
        job = JobDescription.objects.get(pk=job_id)
    return _refresh_links(job, trigger=trigger)
