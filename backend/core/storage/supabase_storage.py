from __future__ import annotations

import logging
import mimetypes
from io import BytesIO

from django.conf import settings
from django.core.files.base import File
from django.core.files.storage import Storage

from core import supabase_helper

logger = logging.getLogger(__name__)


class SupabaseStorage(Storage):
    """Django Storage backend backed by Supabase Storage."""

    def _open(self, name, mode="rb"):
        data = supabase_helper.download_file(name)
        return File(BytesIO(data), name=name)

    def _save(self, name, content):
        if hasattr(content, "seek"):
            try:
                content.seek(0)
            except Exception:
                pass
        data = content.read()
        content_type = getattr(content, "content_type", None) or mimetypes.guess_type(name)[0]
        # Django Storage.save() already resolves collisions via get_available_name();
        # keep the backend upload non-upserting so an existing object can never be overwritten.
        return supabase_helper.upload_bytes(
            data,
            name,
            content_type=content_type or "application/octet-stream",
            upsert=False,
        )

    def delete(self, name):
        if not name:
            return
        logger.info("Automatic storage delete suppressed for %s", name)

    def exists(self, name):
        return supabase_helper.storage_file_exists(name)

    def size(self, name):
        size = supabase_helper.get_file_size(name)
        if size is None:
            raise FileNotFoundError(name)
        return size

    def url(self, name):
        base_url = str(getattr(settings, "MEDIA_URL", "/media/") or "/media/")
        if not base_url.endswith("/"):
            base_url = f"{base_url}/"
        return f"{base_url}{str(name).lstrip('/')}"
