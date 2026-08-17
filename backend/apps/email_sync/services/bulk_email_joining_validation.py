"""
Bulk email joining-date requirement detection — delegates date validity to candidate_validation.
"""

from __future__ import annotations

import re
from datetime import date
from html import unescape
from typing import Iterable

from django.core.exceptions import ValidationError

from apps.candidates import candidate_validation
from apps.candidates.models import Candidate

JOINING_DATE_MERGE_TAG_PATTERN = re.compile(r"\{\{\s*joining_date\s*\}\}", re.IGNORECASE)
HTML_TAG_PATTERN = re.compile(r"<[^>]+>")
CONTEXTUAL_JOINING_LITERAL_PATTERN = re.compile(
    r"(?:expected\s+joining(?:\s+date)?|joining\s+date)\s*:\s*"
    r"("
    r"\d{1,2}/\d{1,2}/\d{4}|"
    r"\d{4}-\d{2}-\d{2}|"
    r"[A-Za-z]+\s+\d{1,2},\s+\d{4}"
    r")",
    re.IGNORECASE,
)

MERGE_TAG_REQUIRED_MESSAGE = "Expected joining must be today or later for: {names}"
LITERAL_PAST_MESSAGE = "Expected joining date in the email cannot be earlier than today."


def joining_validation_error_message(exc: ValidationError) -> str:
    messages = getattr(exc, "messages", None)
    if messages:
        return str(messages[0])
    return str(exc)


def _plain_text_from_html(value: str) -> str:
    text = HTML_TAG_PATTERN.sub(" ", value or "")
    return unescape(re.sub(r"\s+", " ", text)).strip()


def email_uses_joining_date_merge_tag(*, subject_template: str, body_html_template: str) -> bool:
    combined = f"{subject_template}\n{body_html_template}"
    return JOINING_DATE_MERGE_TAG_PATTERN.search(combined) is not None


def extract_contextual_joining_literal_date(*, subject_template: str, body_html_template: str) -> date | None:
    text = _plain_text_from_html(f"{subject_template}\n{body_html_template}")
    match = CONTEXTUAL_JOINING_LITERAL_PATTERN.search(text)
    if match is None:
        return None
    try:
        return candidate_validation.parse_expected_joining_date(match.group(1))
    except ValueError as exc:
        raise ValidationError(str(exc)) from exc


def _candidate_display_name(candidate: Candidate) -> str:
    name = (candidate.full_name or "").strip()
    return name or f"Candidate {candidate.pk}"


def validate_bulk_email_joining_requirements(
    *,
    subject_template: str,
    body_html_template: str,
    candidates: Iterable[Candidate],
) -> None:
    """
    Identify joining-date requirements in the email template and validate affected values.

    Date validity is delegated to candidate_validation.validate_expected_joining_optional.
    """
    uses_merge_tag = email_uses_joining_date_merge_tag(
        subject_template=subject_template,
        body_html_template=body_html_template,
    )
    literal_date = extract_contextual_joining_literal_date(
        subject_template=subject_template,
        body_html_template=body_html_template,
    )

    if not uses_merge_tag and literal_date is None:
        return

    if literal_date is not None:
        try:
            candidate_validation.validate_expected_joining_optional(literal_date)
        except ValueError as exc:
            raise ValidationError(LITERAL_PAST_MESSAGE) from exc

    if not uses_merge_tag:
        return

    affected_names: list[str] = []
    for candidate in candidates:
        if not candidate.expected_joining:
            affected_names.append(_candidate_display_name(candidate))
            continue
        try:
            candidate_validation.validate_expected_joining_optional(candidate.expected_joining)
        except ValueError:
            affected_names.append(_candidate_display_name(candidate))

    if affected_names:
        unique_names = sorted(set(affected_names))
        raise ValidationError(MERGE_TAG_REQUIRED_MESSAGE.format(names=", ".join(unique_names)))
