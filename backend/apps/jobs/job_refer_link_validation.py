"""
Job refer link validation — single source of business rules for create/update.

Constants mirror:
  frontend/src/modules/jobs/validation/job_refer_link_constants.json
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any
from urllib.parse import urlunparse, urlparse

from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import URLValidator

_CONSTANTS_PATH = Path(__file__).resolve().parent / "data" / "job_refer_link_constants.json"
with _CONSTANTS_PATH.open(encoding="utf-8") as _f:
    _C = json.load(_f)

MAX_JOB_REFER_LINKS: int = int(_C["max_job_refer_links"])
MAX_JOB_REFER_LINK_LENGTH: int = int(_C["max_job_refer_link_length"])

_ALLOWED_SCHEMES = frozenset({"http", "https"})
_SCHEME_PREFIX_RE = re.compile(r"^https?://", re.IGNORECASE)
_SCHEME_COLON_RE = re.compile(r"^([a-z][a-z0-9+.-]*):", re.IGNORECASE)
_URL_VALIDATOR = URLValidator(schemes=("http", "https"))


def _reject_disallowed_scheme(raw: str) -> None:
    if _SCHEME_PREFIX_RE.match(raw):
        scheme = raw.split("://", 1)[0].lower()
    elif _SCHEME_COLON_RE.match(raw):
        scheme = raw.split(":", 1)[0].lower()
    else:
        return
    if scheme not in _ALLOWED_SCHEMES:
        raise ValueError(
            f"Only http and https URLs are allowed. Unsupported scheme: {scheme}."
        )


def _canonical_dedupe_key(url: str) -> str:
    parsed = urlparse(url)
    path = parsed.path or ""
    if path == "/":
        path = ""
    elif path.endswith("/"):
        path = path.rstrip("/")
    query = f"?{parsed.query}" if parsed.query else ""
    return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}{path}{query}"


def normalize_job_refer_link(value: Any) -> str:
    """Normalize one job refer link to canonical http/https storage form."""
    if not isinstance(value, str):
        raise ValueError("Each job refer link must be a URL string.")

    raw = value.strip()
    if not raw:
        raise ValueError("Job refer links cannot contain empty values.")

    _reject_disallowed_scheme(raw)

    href = raw if _SCHEME_PREFIX_RE.match(raw) else f"https://{raw}"
    if len(href) > MAX_JOB_REFER_LINK_LENGTH:
        raise ValueError(
            f"Each job refer link must be {MAX_JOB_REFER_LINK_LENGTH} characters or fewer."
        )

    try:
        _URL_VALIDATOR(href)
    except DjangoValidationError as exc:
        raise ValueError(
            "Enter a valid http or https URL (e.g. https://example.com/jobs/123)."
        ) from exc
    parsed = urlparse(href)
    if parsed.scheme not in _ALLOWED_SCHEMES or not parsed.netloc:
        raise ValueError("Enter a valid http or https URL (e.g. https://example.com/jobs/123).")

    path = parsed.path or ""
    if path == "/":
        path = ""
    elif path.endswith("/"):
        path = path.rstrip("/")

    return urlunparse(
        (
            parsed.scheme.lower(),
            parsed.netloc.lower(),
            path,
            parsed.params,
            parsed.query,
            parsed.fragment,
        )
    )


def validate_job_refer_links_list(value: Any) -> list[str]:
    """
    Validate and normalize a list of job refer links.

    - Accepts bare domains (auto-prefixed with https://)
    - Allows only http/https
    - Deduplicates case-insensitively and ignores trailing slashes
    - Enforces MAX_JOB_REFER_LINKS
    """
    if value is None:
        return []
    if not isinstance(value, list):
        raise ValueError("job_refer_links must be a list of URL strings.")

    normalized: list[str] = []
    seen: set[str] = set()
    for item in value:
        link = normalize_job_refer_link(item)
        key = _canonical_dedupe_key(link)
        if key in seen:
            continue
        seen.add(key)
        normalized.append(link)

    if len(normalized) > MAX_JOB_REFER_LINKS:
        raise ValueError(
            f"A job may have at most {MAX_JOB_REFER_LINKS} refer links."
        )
    return normalized
