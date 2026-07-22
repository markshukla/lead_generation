"""
Configurable retention for soft-deleted jobs before permanent purge.

Policy values are read from Django settings (.env → settings.py) so cron/management
commands and services share one source of truth. All resolution flows through
``JobSoftDeleteRetentionPolicy`` and ``get_job_soft_delete_retention_days()``.
"""

from __future__ import annotations

import logging
from enum import Enum

from django.conf import settings

logger = logging.getLogger(__name__)


class JobSoftDeleteRetentionPolicy(str, Enum):
    """Supported retention policies for soft-deleted jobs."""

    DAYS_30 = "30_days"
    DAYS_60 = "60_days"
    DAYS_90 = "90_days"
    CUSTOM = "custom"
    NEVER = "never"

    @classmethod
    def default(cls) -> JobSoftDeleteRetentionPolicy:
        """Safe fallback when settings are missing or invalid."""
        return cls.NEVER

    @classmethod
    def from_settings(cls) -> JobSoftDeleteRetentionPolicy:
        """Resolve the active policy from Django settings."""
        raw = getattr(settings, "JOB_SOFT_DELETE_RETENTION_POLICY", None)
        if raw is None or not str(raw).strip():
            return cls.default()
        normalized = str(raw).strip().lower()
        try:
            return cls(normalized)
        except ValueError:
            fallback = cls.default()
            logger.warning(
                "Invalid JOB_SOFT_DELETE_RETENTION_POLICY=%r; falling back to %s.",
                raw,
                fallback.value,
            )
            return fallback

    def resolve_retention_days(self) -> int | None:
        """
        Return retention day count for this policy.

        ``None`` means automatic purge is disabled or misconfigured.
        """
        if self is JobSoftDeleteRetentionPolicy.NEVER:
            return None
        if self is JobSoftDeleteRetentionPolicy.CUSTOM:
            return _resolve_custom_retention_days()
        return _POLICY_DAY_MAP.get(self)


_POLICY_DAY_MAP: dict[JobSoftDeleteRetentionPolicy, int | None] = {
    JobSoftDeleteRetentionPolicy.DAYS_30: 30,
    JobSoftDeleteRetentionPolicy.DAYS_60: 60,
    JobSoftDeleteRetentionPolicy.DAYS_90: 90,
    JobSoftDeleteRetentionPolicy.CUSTOM: None,
    JobSoftDeleteRetentionPolicy.NEVER: None,
}


def _resolve_custom_retention_days() -> int | None:
    """Read ``JOB_SOFT_DELETE_RETENTION_DAYS`` when policy is CUSTOM."""
    custom = getattr(settings, "JOB_SOFT_DELETE_RETENTION_DAYS", None)
    if custom is None:
        return None
    try:
        days = int(custom)
    except (TypeError, ValueError):
        logger.warning(
            "Invalid JOB_SOFT_DELETE_RETENTION_DAYS=%r for CUSTOM policy; purge disabled.",
            custom,
        )
        return None
    if days <= 0:
        logger.warning(
            "Invalid JOB_SOFT_DELETE_RETENTION_DAYS=%r for CUSTOM policy; purge disabled.",
            custom,
        )
        return None
    return days


def get_job_soft_delete_retention_days() -> int | None:
    """
    Return the number of days to retain soft-deleted jobs before purge.

    Returns ``None`` when retention is disabled (NEVER policy) or misconfigured.
    """
    return JobSoftDeleteRetentionPolicy.from_settings().resolve_retention_days()


def is_retention_enabled() -> bool:
    """True when expired soft-deleted jobs may be permanently purged."""
    return get_job_soft_delete_retention_days() is not None
