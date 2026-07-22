"""
Storage cleanup abstraction for job JD files and future orphan purges.
"""

from __future__ import annotations

import logging
from typing import Iterable

from django.db.models.fields.files import FieldFile

from apps.authentication.helpers import safe_delete_file

logger = logging.getLogger(__name__)


class StorageCleanupService:
    """Centralizes file deletion so lifecycle/purge paths do not duplicate S3 logic."""

    @staticmethod
    def delete_file(file_field: FieldFile | None) -> bool:
        """Delete a stored file if present. Returns True when a delete was attempted."""
        if not file_field:
            return False
        name = getattr(file_field, "name", None)
        if not name:
            return False
        safe_delete_file(file_field)
        return True

    @staticmethod
    def delete_files(file_fields: Iterable[FieldFile | None]) -> int:
        """Delete multiple files; returns count of delete attempts."""
        count = 0
        for field in file_fields:
            if StorageCleanupService.delete_file(field):
                count += 1
        return count
