"""
Human-readable download filenames for resume and JD stream/ZIP endpoints.
"""

from __future__ import annotations

import os
import re
import unicodedata
from datetime import date

from django.utils import timezone

_NON_ALNUM_RUN = re.compile(r"[^A-Za-z0-9]+")
_MULTI_HYPHEN = re.compile(r"-+")


def sanitize_part(text: str | None, fallback: str) -> str:
    """Normalize text into a safe hyphen-separated filename segment."""
    normalized = unicodedata.normalize("NFKC", str(text or "").strip())
    cleaned = _NON_ALNUM_RUN.sub("-", normalized)
    cleaned = _MULTI_HYPHEN.sub("-", cleaned).strip("-")
    return cleaned or fallback


def _extension_from_stored_path(stored_path: str, fallback: str = ".pdf") -> str:
    _, ext = os.path.splitext(os.path.basename(str(stored_path or "").replace("\\", "/")))
    return ext if ext else fallback


def resume_filename(
    name: str | None,
    stored_path: str,
    *,
    on_date: date | None = None,
) -> str:
    """Build ``YYYY-MM-DD-Candidate-Name.ext`` for resume downloads."""
    day = on_date or timezone.localdate()
    safe_name = sanitize_part(name, "Candidate")
    ext = _extension_from_stored_path(stored_path)
    return f"{day.isoformat()}-{safe_name}{ext}"


def jd_filename(
    company: str | None,
    title: str | None,
    stored_path: str,
) -> str:
    """Build ``Company-Job-Title.ext`` for JD downloads."""
    safe_company = sanitize_part(company, "Company")
    safe_title = sanitize_part(title, "Job")
    ext = _extension_from_stored_path(stored_path)
    return f"{safe_company}-{safe_title}{ext}"


def resume_zip_member(
    name: str | None,
    email: str | None,
    pk: int,
    stored_path: str,
    used: set[str],
    *,
    on_date: date | None = None,
) -> str:
    """Unique ZIP member name with the same format as :func:`resume_filename`."""
    label = (name or "").strip() or (email or "").strip() or f"Candidate_{pk}"
    base = resume_filename(label, stored_path, on_date=on_date)
    if base not in used:
        used.add(base)
        return base

    stem, ext = os.path.splitext(base)
    counter = 2
    while True:
        candidate = f"{stem}-{counter}{ext}"
        if candidate not in used:
            used.add(candidate)
            return candidate
        counter += 1
