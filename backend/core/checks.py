"""Django system checks for file-storage configuration."""

from __future__ import annotations

from django.conf import settings
from django.core import checks

from core import supabase_helper


def _check_supabase_storage(*, deploy: bool) -> list[checks.CheckMessage]:
    try:
        supabase_helper.validate_supabase_config()
    except ValueError as exc:
        msg = (
            f"Supabase file storage is not configured ({exc}). "
            "File uploads (JDs, resumes, attachments) will fail with 503. "
            "Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_STORAGE_BUCKET, "
            "or set USE_LOCAL_MEDIA=True for local development."
        )
        if deploy:
            return [checks.Error(msg, id="core.E001")]
        return [checks.Warning(msg, id="core.W001")]
    return []


def _check_s3_storage(*, deploy: bool) -> list[checks.CheckMessage]:
    required = [
        "AWS_ACCESS_KEY_ID",
        "AWS_SECRET_ACCESS_KEY",
        "AWS_S3_REGION_NAME",
        "AWS_STORAGE_BUCKET_NAME",
    ]
    missing = [key for key in required if not str(getattr(settings, key, "") or "").strip()]
    if not missing:
        return []
    msg = f"S3 file storage is missing required settings: {', '.join(missing)}."
    if deploy:
        return [checks.Error(msg, id="core.E002")]
    return [checks.Warning(msg, id="core.W002")]


@checks.register(checks.Tags.files)
def check_storage_configuration(app_configs, **kwargs) -> list[checks.CheckMessage]:
    """Warn in dev and fail --deploy checks when the active storage backend is misconfigured."""
    deploy = bool(kwargs.get("deploy", False))
    if getattr(settings, "USE_S3", False):
        return _check_s3_storage(deploy=deploy)
    if getattr(settings, "USE_LOCAL_MEDIA", False):
        return []
    return _check_supabase_storage(deploy=deploy)
