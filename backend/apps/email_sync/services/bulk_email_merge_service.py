"""
Server-side merge tag resolution for bulk email.
"""

from __future__ import annotations

from html import escape
import re
from typing import Any

from django.conf import settings

from apps.authentication.models import User
from apps.candidates.models import Candidate
from apps.email_sync.constants import (
    BULK_EMAIL_MERGE_TAG_ALLOWLIST,
    BULK_EMAIL_RECRUITER_FALLBACK_NAME,
)
from apps.email_sync.utils.email_identity import get_company_mailbox_normalized
from apps.jobs.models import JobDescription

MERGE_PATTERN = re.compile(r"\{\{(\w+)\}\}")


def _as_text(value: Any, *, default: str = "") -> str:
    """Safely coerce model field values (e.g. PhoneNumber) to stripped text."""
    if value is None:
        return default
    return str(value).strip()


def _coordinator_display_name(user: User | None) -> str:
    if not user:
        return BULK_EMAIL_RECRUITER_FALLBACK_NAME
    name = f"{_as_text(user.first_name)} {_as_text(user.last_name)}".strip()
    return name or BULK_EMAIL_RECRUITER_FALLBACK_NAME


def _coordinator_email(user: User | None) -> str:
    if user and user.email:
        return _as_text(user.email)
    return get_company_mailbox_normalized() or _as_text(getattr(settings, "OUTLOOK_MAILBOX", ""))


def build_merge_context(
    *,
    candidate: Candidate,
    job: JobDescription | None,
    coordinator: User | None,
) -> dict[str, str]:
    company_name = ""
    job_title = (
        _as_text(candidate.designation_applied_for)
        or _as_text(candidate.industry_designation)
        or _as_text(candidate.current_title)
        or "Open Role"
    )
    job_location = ""
    if job:
        company_name = _as_text(job.lead.company_name if job.lead_id else "")
        raw_title = _as_text(job.client_job_designation) or _as_text(job.industry_designation) or job_title
        job_title = raw_title.rstrip(",")
        job_location = _as_text(job.job_location)

    return {
        "candidate_name": _as_text(candidate.full_name, default=f"Candidate {candidate.pk}"),
        "candidate_email": _as_text(candidate.primary_email),
        "candidate_phone": _as_text(candidate.phone),
        "job_title": job_title,
        "job_location": job_location or "Bengaluru, India",
        "salary": "",
        "company_name": company_name or _as_text(candidate.current_company, default="Company"),
        "company_website": "",
        "recruiter_name": _coordinator_display_name(coordinator),
        "recruiter_email": _coordinator_email(coordinator),
        "interview_date": "",
        "interview_time": "",
        "meeting_link": "",
        "joining_date": "",
        "offer_amount": "",
    }


def find_unknown_merge_tags(content: str) -> set[str]:
    return {
        match.group(1)
        for match in MERGE_PATTERN.finditer(content or "")
        if match.group(1) not in BULK_EMAIL_MERGE_TAG_ALLOWLIST
    }


def apply_merge_tags(content: str, context: dict[str, str], *, escape_values: bool = False) -> str:
    def _replace(match: re.Match) -> str:
        key = match.group(1)
        if key not in BULK_EMAIL_MERGE_TAG_ALLOWLIST:
            return match.group(0)
        value = context.get(key, "")
        if value is None or _as_text(value) == "":
            return match.group(0)
        text = str(value)
        return escape(text) if escape_values else text

    return MERGE_PATTERN.sub(_replace, content or "")
