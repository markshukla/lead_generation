"""
Resume upload size limits — enforced via ``MAX_RESUME_FILE_SIZE_MB`` in settings / .env.

Nginx ``client_max_body_size`` is configured separately as ``NGINX_CLIENT_MAX_BODY_SIZE_MB``
in the deploy environment (must be greater than the resume limit).
"""

from __future__ import annotations

from typing import Any

from django.conf import settings

BYTES_PER_MB = 1024 * 1024


def get_max_resume_file_size_mb() -> float:
    return max(0.1, float(settings.MAX_RESUME_FILE_SIZE_MB))


def get_max_resume_file_bytes() -> int:
    return int(get_max_resume_file_size_mb() * BYTES_PER_MB)


def format_max_resume_size_label() -> str:
    mb = get_max_resume_file_size_mb()
    if mb == int(mb):
        return f"{int(mb)} MB"
    return f"{mb:g} MB"


def resume_file_too_large_message() -> str:
    return f"Resume file exceeds the maximum size of {format_max_resume_size_label()}."


def get_resume_bulk_max_files() -> int:
    return max(1, int(settings.RESUME_BULK_MAX_FILES))


def get_resume_bulk_max_total_bytes() -> int:
    """
    Combined bulk-parse cap. When ``RESUME_BULK_MAX_TOTAL_BYTES`` is unset (0),
    defaults to ``max_files * max_resume_file_bytes``.
    """
    explicit = int(settings.RESUME_BULK_MAX_TOTAL_BYTES or 0)
    if explicit > 0:
        return explicit
    return get_resume_bulk_max_files() * get_max_resume_file_bytes()


def resume_bulk_total_too_large_message() -> str:
    total_mb = get_resume_bulk_max_total_bytes() / BYTES_PER_MB
    if total_mb == int(total_mb):
        label = f"{int(total_mb)} MB"
    else:
        label = f"{total_mb:g} MB"
    return f"Total upload size exceeds the configured limit ({label})."


def validate_resume_file_size(uploaded_file: Any) -> None:
    """
    Raise :class:`apps.candidates.services.resume_parser.ResumeParseError` when
    the upload exceeds :func:`get_max_resume_file_bytes`.
    """
    from apps.candidates.services.resume_parser import ResumeParseError

    size = int(getattr(uploaded_file, "size", 0) or 0)
    if size <= 0:
        return
    if size > get_max_resume_file_bytes():
        raise ResumeParseError(resume_file_too_large_message())


def get_max_jd_file_size_mb() -> float:
    return max(0.1, float(settings.MAX_JD_FILE_SIZE_MB))


def get_max_jd_file_bytes() -> int:
    return int(get_max_jd_file_size_mb() * BYTES_PER_MB)


def format_max_jd_size_label() -> str:
    mb = get_max_jd_file_size_mb()
    if mb == int(mb):
        return f"{int(mb)} MB"
    return f"{mb:g} MB"


def jd_file_too_large_message() -> str:
    return f"Job description file exceeds the maximum size of {format_max_jd_size_label()}."


def validate_jd_file_size(uploaded_file: Any) -> None:
    """Raise :class:`rest_framework.serializers.ValidationError` when upload is too large."""
    from rest_framework import serializers

    size = int(getattr(uploaded_file, "size", 0) or 0)
    if size <= 0:
        return
    if size > get_max_jd_file_bytes():
        raise serializers.ValidationError(jd_file_too_large_message())


def public_upload_config() -> dict[str, Any]:
    """Serializable limits for ``GET /config/public/``."""
    from apps.candidates.services.resume_parser import get_supported_extensions
    from core.whatsapp_feature import is_whatsapp_enabled

    return {
        "enable_whatsapp": is_whatsapp_enabled(),
        "uploads": {
            "max_resume_file_size_mb": get_max_resume_file_size_mb(),
            "max_resume_file_bytes": get_max_resume_file_bytes(),
            "max_resume_bulk_files": get_resume_bulk_max_files(),
            "max_resume_bulk_total_bytes": get_resume_bulk_max_total_bytes(),
            "supported_resume_extensions": sorted(get_supported_extensions()),
            "max_jd_file_size_mb": get_max_jd_file_size_mb(),
            "max_jd_file_bytes": get_max_jd_file_bytes(),
        },
    }
