"""
Job lifecycle: archive, soft delete, restore, and retention purge.
"""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Optional

from django.contrib.auth.models import AbstractBaseUser
from django.db import transaction
from django.utils import timezone

from apps.jobs.constants.retention import get_job_soft_delete_retention_days
from apps.jobs.models import JobDescription
from apps.jobs.services.restore_service import RestoreService

logger = logging.getLogger(__name__)


@transaction.atomic
def archive_job(*, instance: JobDescription, user: AbstractBaseUser) -> JobDescription:
    """Mark a job archived without touching related pipeline rows."""
    if instance.is_archived:
        return instance
    instance.is_archived = True
    instance.archived_at = timezone.now()
    instance.archived_by = user
    instance.save(update_fields=["is_archived", "archived_at", "archived_by", "updated_at"])
    return instance


@transaction.atomic
def restore_archived_job(*, instance: JobDescription) -> JobDescription:
    """Clear archive metadata and return the job to default lists."""
    if not instance.is_archived:
        return instance
    instance.is_archived = False
    instance.archived_at = None
    instance.archived_by = None
    instance.save(update_fields=["is_archived", "archived_at", "archived_by", "updated_at"])
    return instance


@transaction.atomic
def soft_delete_job(
    *,
    instance: JobDescription,
    user: AbstractBaseUser | None = None,
) -> None:
    """
    Soft-delete the job and related CASCADE rows.

    Does NOT remove JD files from storage — files are purged only on hard delete.
    """
    if not instance.is_active:
        return
    instance.deleted_at = timezone.now()
    instance.deleted_by = user
    instance.save(update_fields=["deleted_at", "deleted_by", "updated_at"])
    instance.delete()


@transaction.atomic
def restore_deleted_job(*, instance: JobDescription) -> JobDescription:
    """Restore a soft-deleted job and its related soft-deleted rows."""
    return RestoreService.restore_soft_deleted_job(instance=instance)


@transaction.atomic
def hard_delete_job(*, instance: JobDescription) -> None:
    """
    Hard delete is disabled by preservation policy.

    Jobs remain soft-deleted unless an explicitly approved manual database
    operation is performed outside the application.
    """
    logger.warning("Job hard delete suppressed by preservation policy job_id=%s", instance.pk)


def job_soft_delete_retention_cutoff() -> timezone.datetime | None:
    """Return the oldest ``deleted_at`` still within retention, or None if disabled."""
    days = get_job_soft_delete_retention_days()
    if days is None:
        return None
    return timezone.now() - timedelta(days=days)


def queryset_expired_soft_deleted_jobs():
    """Soft-deleted jobs whose retention window has elapsed."""
    cutoff = job_soft_delete_retention_cutoff()
    if cutoff is None:
        return JobDescription.all_objects.none()
    return JobDescription.all_objects.filter(is_active=False, deleted_at__lte=cutoff)


@transaction.atomic
def purge_expired_soft_deleted_jobs(*, limit: Optional[int] = None) -> int:
    """
    Permanent job purge is disabled by preservation policy.

    Returns 0 so callers preserve their existing API contract without deleting rows.
    """
    qs = queryset_expired_soft_deleted_jobs().order_by("deleted_at")
    if limit is not None:
        qs = qs[:limit]
    suppressed = qs.count()
    if suppressed:
        logger.warning(
            "Job retention purge suppressed by preservation policy count=%s",
            suppressed,
        )
    return 0
