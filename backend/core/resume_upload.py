"""
Shared resume upload validation.

Delegates extension and size checks to the candidates resume pipeline so
Bench Pool and other modules reuse the same rules without duplicating logic.
"""

from __future__ import annotations

from typing import Any


def validate_resume_upload_file(uploaded_file: Any, *, allow_empty: bool = False) -> Any:
    """
    Validate a resume upload (extension + size).

    Raises ``ResumeParseError`` from ``apps.candidates.services.resume_parser``.
    """
    if uploaded_file in (None, ""):
        if allow_empty:
            return uploaded_file
        return uploaded_file

    from apps.candidates.services import resume_service

    name = getattr(uploaded_file, "name", "") or ""
    resume_service.validate_supported_extension(name)
    resume_service.validate_resume_upload_security(uploaded_file)
    return uploaded_file
