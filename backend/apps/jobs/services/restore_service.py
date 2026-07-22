"""
Restore soft-deleted jobs and validate recoverability.
"""

from __future__ import annotations

from django.db import transaction

from apps.jobs.models import JobDescription


class RestoreService:
    """Reusable restore operations built on SoftDeleteModel.undelete()."""

    @staticmethod
    def validate_restore(instance: JobDescription) -> None:
        if instance.is_active:
            return
        if not instance.pk:
            raise ValueError("Cannot restore a job without a primary key.")

    @staticmethod
    @transaction.atomic
    def restore_soft_deleted_job(*, instance: JobDescription) -> JobDescription:
        """
        Restore a soft-deleted job and CASCADE-related SoftDeleteModel rows.

        JD files are preserved on disk during soft delete; undelete() restores DB rows only.
        """
        RestoreService.validate_restore(instance)
        instance.undelete()
        instance.deleted_at = None
        instance.deleted_by = None
        instance.save(update_fields=["deleted_at", "deleted_by", "updated_at"])
        instance.refresh_from_db()
        return instance
