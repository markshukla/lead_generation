"""
Job Description Parsing
=======================
Rule-based JD extraction with optional Gemini enrichment when structured
sections (skills / responsibilities) are missing after the rule pass.
"""

from __future__ import annotations

import re
from typing import Any

from core import enums
from core.ai import is_provider_configured, parse_jd_with_llm
from core.parsing import (
    clean_text,
    dedupe_preserving_order,
    extract_document_text,
    extract_labeled_value,
    extract_structured_list_section,
    field_confidence,
    is_populated,
    normalize_html_text,
    normalize_line_endings,
    split_mandatory_optional_items,
)
from core.parsing.exceptions import UnsupportedDocumentError
from core.parsing.config_loader import load_all_jd_section_stop_headings, load_jd_section_headings

MAX_JD_TEXT_CHARS = 500_000

_JD_IMPORTANT_KEYS = [
    "client_job_designation",
    "industry_designation",
    "job_location",
    "job_type",
    "experience_min",
    "salary_min",
]

_AI_GAP_FILL_KEYS = frozenset({
    "client_job_designation",
    "industry_designation",
    "job_location",
    "mandatory_skills",
    "optional_skills",
    "key_responsibilities",
})

_RULES_PREFERRED_KEYS = frozenset({
    "job_type",
    "experience_min",
    "experience_max",
    "salary_min",
    "salary_max",
    "salary_currency",
    "tags",
})

_JD_SECTION_HEADINGS = load_jd_section_headings()
_MANDATORY_SKILL_HEADINGS = _JD_SECTION_HEADINGS["mandatory_skill_headings"]
_OPTIONAL_SKILL_HEADINGS = _JD_SECTION_HEADINGS["optional_skill_headings"]
_KEY_RESPONSIBILITY_HEADINGS = _JD_SECTION_HEADINGS["key_responsibility_headings"]
_JD_METADATA_STOP_HEADINGS = _JD_SECTION_HEADINGS["metadata_stop_headings"]
_ALL_JD_SECTION_STOP_HEADINGS = load_all_jd_section_stop_headings()

_SALARY_PATTERN = re.compile(
    r"(?i)(?:salary|ctc|compensation|package)[^\n\r\d]{0,30}(\d+(?:\.\d+)?)\s*(lpa|lakh|lakhs|k)?(?:\s*(?:to|-|–|—)\s*(\d+(?:\.\d+)?)\s*(lpa|lakh|lakhs|k)?)?"
)

_REMOTE_WFH_RE = re.compile(r"\b(remote|work from home|wfh)\b", re.IGNORECASE)


def parse_job_description_upload(uploaded_file) -> dict:
    """Extract best-effort job fields from an uploaded JD document."""
    text = extract_document_text(
        uploaded_file,
        supported_extensions=frozenset({".pdf", ".docx", ".txt"}),
        unsupported_message="Unsupported job description format for autofill.",
    )
    if not text.strip():
        return {
            "fields": {},
            "warnings": ["No readable text was detected from this job description."],
            "confidence": 0.0,
            "source": {"rules": True, "ai": False},
        }

    return _build_jd_parse_result(text, empty_warning="No job details were detected from this document.")


def parse_job_description_text(jd_text: str) -> dict:
    """
    Same rule-based extraction as uploads, but from pasted plain or lightly-normalized HTML text.
    """
    plain = normalize_html_text(jd_text or "")
    if not plain.strip():
        return {
            "fields": {},
            "warnings": ["Paste some job description text to parse."],
            "confidence": 0.0,
            "source": {"rules": True, "ai": False},
        }

    if len(plain) > MAX_JD_TEXT_CHARS:
        plain = plain[:MAX_JD_TEXT_CHARS]

    return _build_jd_parse_result(plain, empty_warning="No job details were detected from this text.")


def _build_jd_parse_result(text: str, *, empty_warning: str) -> dict:
    rule_fields = _parse_job_fields_from_text(text)

    used_ai = False
    fields = rule_fields
    if _jd_needs_ai_enrichment(rule_fields) and is_provider_configured():
        ai_fields = parse_jd_with_llm(text)
        if ai_fields:
            used_ai = True
        fields = _merge_jd_fields(rule_fields, ai_fields)

    warnings: list[str] = []
    if not _has_detected_job_fields(fields):
        warnings.append(empty_warning)

    return {
        "fields": fields,
        "warnings": warnings,
        "confidence": field_confidence(fields, _JD_IMPORTANT_KEYS),
        "source": {"rules": True, "ai": used_ai},
        "raw_text": text,
    }


def _jd_needs_ai_enrichment(fields: dict) -> bool:
    return not (
        fields.get("mandatory_skills")
        or fields.get("optional_skills")
        or fields.get("key_responsibilities")
    )


def _merge_jd_fields(rule_fields: dict[str, Any], ai_fields: dict[str, Any]) -> dict[str, Any]:
    """
    Combine rule and AI outputs. Rule extractions are never overwritten; AI
    fills only empty keys among structured and scalar JD fields.
    """
    if not ai_fields:
        return dict(rule_fields)

    merged = dict(rule_fields)

    for key, value in ai_fields.items():
        if not is_populated(value):
            continue

        existing = merged.get(key)

        if key in _RULES_PREFERRED_KEYS:
            if not is_populated(existing):
                merged[key] = value
            continue

        if key in _AI_GAP_FILL_KEYS:
            if not is_populated(existing):
                merged[key] = value
            continue

        if not is_populated(existing):
            merged[key] = value

    return merged


def _parse_job_fields_from_text(text: str) -> dict:
    normalized_text = normalize_line_endings(text)
    lines = [line.strip(" \t:-") for line in normalized_text.splitlines() if line.strip()]
    fields: dict = {
        "mandatory_skills": [],
        "optional_skills": [],
        "key_responsibilities": [],
    }

    title = (
        extract_labeled_value(
            normalized_text,
            [
                "job title",
                "position title",
                "position",
                "role",
                "designation",
            ],
            max_len=100,
        )
        or _infer_title_from_lines(lines)
    )
    if title:
        fields["client_job_designation"] = title
        fields["industry_designation"] = _simplify_designation(title)

    location = extract_labeled_value(
        normalized_text,
        ["location", "job location", "work location", "place of work"],
        max_len=100,
    )
    if location:
        fields["job_location"] = location

    job_type = _infer_job_type(normalized_text)
    if job_type:
        fields["job_type"] = job_type

    exp_min, exp_max = _extract_experience_range(normalized_text)
    if exp_min is not None:
        fields["experience_min"] = exp_min
    if exp_max is not None:
        fields["experience_max"] = exp_max

    salary_min, salary_max, currency = _extract_salary(normalized_text)
    if salary_min is not None:
        fields["salary_min"] = salary_min
    if salary_max is not None:
        fields["salary_max"] = salary_max
    if currency:
        fields["salary_currency"] = currency

    tags = _extract_tags(normalized_text)
    if tags:
        fields["tags"] = tags

    skill_section_items = extract_structured_list_section(
        normalized_text,
        _MANDATORY_SKILL_HEADINGS,
        stop_headings=_ALL_JD_SECTION_STOP_HEADINGS,
    )
    mandatory_skills, optional_from_skills = split_mandatory_optional_items(skill_section_items)
    dedicated_optional = extract_structured_list_section(
        normalized_text,
        _OPTIONAL_SKILL_HEADINGS,
        stop_headings=_ALL_JD_SECTION_STOP_HEADINGS,
    )
    fields["mandatory_skills"] = mandatory_skills
    fields["optional_skills"] = dedupe_preserving_order(
        (optional_from_skills + dedicated_optional)[:20]
    )
    fields["key_responsibilities"] = extract_structured_list_section(
        normalized_text,
        _KEY_RESPONSIBILITY_HEADINGS,
        stop_headings=_ALL_JD_SECTION_STOP_HEADINGS,
        max_items=12,
        max_len=500,
    )

    return fields


def _infer_title_from_lines(lines: list[str]) -> str | None:
    skip_tokens = {
        "job description",
        "role description",
        "about us",
        "responsibilities",
        "requirements",
        "skills",
    }
    for line in lines[:8]:
        lowered = line.lower()
        if lowered in skip_tokens or len(line) < 3 or len(line) > 100:
            continue
        if any(
            token in lowered
            for token in (
                "engineer",
                "developer",
                "manager",
                "analyst",
                "designer",
                "architect",
                "consultant",
            )
        ):
            return clean_text(line, max_len=100)
    return None


def _simplify_designation(title: str) -> str:
    cleaned = re.sub(
        r"\b(senior|sr\.?|junior|jr\.?|lead|principal|staff|urgent|hiring)\b",
        "",
        title,
        flags=re.IGNORECASE,
    )
    simplified = clean_text(cleaned, max_len=100)
    return simplified or title[:100]


def _infer_job_type(text: str) -> str | None:
    lowered = text.lower()
    if re.search(r"\b(part[-\s]?time)\b", lowered):
        return enums.JobTypeChoice.PART_TIME
    if re.search(r"\b(contract|freelance|consultant|consulting)\b", lowered):
        return enums.JobTypeChoice.CONTRACT
    if _REMOTE_WFH_RE.search(lowered):
        return enums.JobTypeChoice.REMOTE
    if re.search(r"\b(full[-\s]?time|permanent)\b", lowered):
        return enums.JobTypeChoice.FULL_TIME
    return None


def _extract_experience_range(text: str) -> tuple[int | None, int | None]:
    patterns = [
        r"(?i)(?:experience|exp)[^\n\r\d]{0,30}(\d{1,2})\s*(?:\+|to|-|–|—)\s*(\d{1,2})?\s*(?:years?|yrs?)",
        r"(?i)(\d{1,2})\s*(?:\+|to|-|–|—)\s*(\d{1,2})?\s*(?:years?|yrs?)(?:\s+of)?\s+(?:experience|exp)",
    ]
    for pattern in patterns:
        match = re.search(pattern, text)
        if match:
            first = int(match.group(1))
            second = int(match.group(2)) if match.group(2) else None
            return first, second if second is not None else first
    return None, None


def _extract_salary(text: str) -> tuple[int | None, int | None, str | None]:
    currency_match = re.search(r"(?i)\b(INR|USD|EUR|GBP|AED)\b|₹|\$|rs\.?", text)
    currency = None
    if currency_match:
        token = currency_match.group(0).upper()
        currency = "INR" if token in {"₹", "RS", "RS."} else ("USD" if token == "$" else token)

    match = _SALARY_PATTERN.search(text)
    if not match:
        return None, None, currency

    shared_unit = match.group(2) or match.group(4)
    first = _salary_number(match.group(1), shared_unit)
    second = _salary_number(match.group(3), match.group(4) or shared_unit) if match.group(3) else None
    return first, second, currency


def _salary_number(raw: str | None, unit: str | None) -> int | None:
    if raw is None:
        return None
    value = float(raw)
    unit_norm = (unit or "").lower()
    if unit_norm in {"lpa", "lakh", "lakhs"}:
        value *= 100000
    elif unit_norm == "k":
        value *= 1000
    return int(value)


def _extract_tags(text: str) -> list[str]:
    tags: list[str] = []
    if _REMOTE_WFH_RE.search(text):
        tags.append("Remote")
    tag_rules = [
        ("Contract", r"\b(contract|freelance)\b"),
        ("Urgent", r"\b(urgent|immediate joiner|immediate)\b"),
    ]
    for label, pattern in tag_rules:
        if re.search(pattern, text, flags=re.IGNORECASE):
            tags.append(label)
    return tags


def _has_detected_job_fields(fields: dict) -> bool:
    return any(bool(value) for value in fields.values())


__all__ = [
    "MAX_JD_TEXT_CHARS",
    "UnsupportedDocumentError",
    "parse_job_description_text",
    "parse_job_description_upload",
]
