"""
Server-side merge tag resolution for bulk email.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal, InvalidOperation
from html import escape
import re
from typing import Any

from django.conf import settings
from django.utils import timezone

from apps.authentication.models import User
from apps.candidates.models import Candidate
from apps.email_sync.constants import (
    BULK_EMAIL_MERGE_TAG_ALLOWLIST,
    BULK_EMAIL_RECRUITER_FALLBACK_NAME,
)
from apps.email_sync.utils.email_identity import get_company_mailbox_normalized
from apps.event_calendar.models import CalendarEvent
from apps.jobs.models import JobDescription

MERGE_PATTERN = re.compile(r"\{\{(\w+)\}\}")


def _as_text(value: Any, *, default: str = "") -> str:
    """Safely coerce model field values (e.g. PhoneNumber) to stripped text."""
    if value is None:
        return default
    return str(value).strip()


def _format_decimal(value: Any) -> str:
    if value is None or value == "":
        return ""
    try:
        decimal_value = value if isinstance(value, Decimal) else Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        return _as_text(value)
    normalized = decimal_value.normalize()
    text = format(normalized, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text


def _format_joining_date(value: date | None) -> str:
    if value is None:
        return ""
    return value.strftime("%b %d, %Y")


def _format_job_salary(job: JobDescription | None) -> str:
    if job is None:
        return ""
    salary_min = job.salary_min
    salary_max = job.salary_max
    currency = _as_text(job.salary_currency)
    if salary_min is not None and salary_max is not None:
        if salary_min == salary_max:
            base = f"{salary_min:,}"
        else:
            base = f"{salary_min:,} - {salary_max:,}"
        return f"{base} {currency}".strip() if currency else base
    if salary_min is not None:
        base = f"{salary_min:,}"
        return f"{base} {currency}".strip() if currency else base
    if salary_max is not None:
        base = f"{salary_max:,}"
        return f"{base} {currency}".strip() if currency else base
    return ""


def _format_company_website(domain: str) -> str:
    cleaned = domain.strip()
    if not cleaned:
        return ""
    if cleaned.startswith(("http://", "https://")):
        return cleaned
    return f"https://{cleaned}"


def _extract_meeting_link(additional_info: Any) -> str:
    if not isinstance(additional_info, dict):
        return ""
    for key in ("meeting_link", "meeting_url", "url", "link", "teams_link", "zoom_link"):
        value = _as_text(additional_info.get(key))
        if value:
            return value
    return ""


def _next_calendar_event(candidate_id: int) -> CalendarEvent | None:
    now = timezone.now()
    upcoming = (
        CalendarEvent.objects.filter(candidate_id=candidate_id, start_at__gte=now)
        .order_by("start_at")
        .first()
    )
    if upcoming is not None:
        return upcoming
    return CalendarEvent.objects.filter(candidate_id=candidate_id).order_by("-start_at").first()


def _coordinator_display_name(user: User | None) -> str:
    if not user:
        return BULK_EMAIL_RECRUITER_FALLBACK_NAME
    name = f"{_as_text(user.first_name)} {_as_text(user.last_name)}".strip()
    return name or BULK_EMAIL_RECRUITER_FALLBACK_NAME


def _coordinator_email(user: User | None) -> str:
    if user and user.email:
        return _as_text(user.email)
    return get_company_mailbox_normalized() or _as_text(getattr(settings, "OUTLOOK_MAILBOX", ""))


def resolve_job_for_bulk_email(
    *,
    user: User,
    candidate: Candidate,
    job_id: int | None = None,
    company_id: str | None = None,
) -> JobDescription | None:
    """Resolve the job used for merge tags — explicit job_id or first active candidate link."""
    from apps.jobs import selectors as job_selectors

    queryset = job_selectors.get_job_queryset_for_user(
        user=user,
        company_id=company_id,
    ).select_related("client")
    if job_id is not None:
        return queryset.filter(pk=job_id).first()

    from apps.candidates.models import CandidateJobCorelation

    link = (
        CandidateJobCorelation.objects.filter(candidate_id=candidate.pk, is_active=True)
        .order_by("-updated_at", "-id")
        .first()
    )
    if link is None:
        return None
    return queryset.filter(pk=link.job_description_id).first()


def build_merge_context(
    *,
    candidate: Candidate,
    job: JobDescription | None,
    coordinator: User | None,
) -> dict[str, str]:
    company_name = ""
    company_domain = ""
    job_title = (
        _as_text(candidate.designation_applied_for)
        or _as_text(candidate.industry_designation)
        or _as_text(candidate.current_title)
        or "Open Role"
    )
    job_location = ""
    salary = _format_decimal(candidate.expected_ctc) or _format_decimal(candidate.current_ctc)

    if job:
        if job.client_id and job.client:
            company_name = _as_text(job.client.company_name)
            company_domain = _as_text(job.client.company_domain)
        raw_title = _as_text(job.client_job_designation) or _as_text(job.industry_designation) or job_title
        job_title = raw_title.rstrip(",")
        job_location = _as_text(job.job_location)
        salary = _format_job_salary(job) or salary

    interview_date = ""
    interview_time = ""
    meeting_link = ""
    event = _next_calendar_event(candidate.pk)
    if event and event.start_at:
        start_at = event.start_at
        if timezone.is_aware(start_at):
            start_at = timezone.localtime(start_at)
        interview_date = start_at.strftime("%b %d, %Y")
        interview_time = start_at.strftime("%I:%M %p").lstrip("0")
        meeting_link = _extract_meeting_link(event.additional_info)

    return {
        "candidate_name": _as_text(candidate.full_name, default=f"Candidate {candidate.pk}"),
        "candidate_email": _as_text(candidate.primary_email),
        "candidate_phone": _as_text(candidate.phone),
        "job_title": job_title,
        "job_location": job_location or "Bengaluru, India",
        "salary": salary,
        "company_name": company_name or _as_text(candidate.current_company, default="Company"),
        "company_website": _format_company_website(company_domain),
        "recruiter_name": _coordinator_display_name(coordinator),
        "recruiter_email": _coordinator_email(coordinator),
        "interview_date": interview_date,
        "interview_time": interview_time,
        "meeting_link": meeting_link,
        "joining_date": _format_joining_date(candidate.expected_joining),
        "offer_amount": _format_decimal(candidate.expected_ctc),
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
        raw_value = context.get(key, "")
        if raw_value is None:
            text = ""
        else:
            text = str(raw_value)
        return escape(text) if escape_values else text

    return MERGE_PATTERN.sub(_replace, content or "")
