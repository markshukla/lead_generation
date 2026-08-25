"""
Resume Service
==============
Normalize parsed resume fields, validation helpers, and public autofill entry points.

Rule-based text extraction and parsing heuristics live in ``resume_parser.py``.
Full orchestration (AI fallback, merge, confidence) lives in ``resume_pipeline.py``.
"""

from __future__ import annotations

import logging
from typing import Any, Callable

from apps.candidates import candidate_validation
from apps.candidates.services import resume_parser
from core.parsing.utils import clean_text, normalize_string_list

logger = logging.getLogger(__name__)

# Re-export parser symbols so existing imports from this module keep working.
DEFAULT_RESUME_PARSER_CONFIG = resume_parser.DEFAULT_RESUME_PARSER_CONFIG
NO_DETAILS_MESSAGE = resume_parser.NO_DETAILS_MESSAGE
NO_READABLE_TEXT_MESSAGE = resume_parser.NO_READABLE_TEXT_MESSAGE
ResumeParseError = resume_parser.ResumeParseError
UNSUPPORTED_EXTENSION_MESSAGE = resume_parser.UNSUPPORTED_EXTENSION_MESSAGE
extract_resume_text = resume_parser.extract_resume_text
get_supported_extensions = resume_parser.get_supported_extensions
parse_candidate_fields_from_text = resume_parser.parse_candidate_fields_from_text
validate_supported_extension = resume_parser.validate_supported_extension

AI_FALLBACK_USED_MESSAGE = "AI assistance was used to complete missing fields."
AI_FALLBACK_UNAVAILABLE_MESSAGE = (
    "AI assistance was attempted but returned no result "
    "(check GEMINI_API_KEY / RESUME_LLM_MODEL and restart the server)."
)

FIELD_NORMALIZERS: dict[str, Callable[[Any], Any]] = {}


def register_field_normalizer(field_name: str) -> Callable[[Callable[[Any], Any]], Callable[[Any], Any]]:
    def decorator(func: Callable[[Any], Any]) -> Callable[[Any], Any]:
        FIELD_NORMALIZERS[field_name] = func
        return func

    return decorator


@register_field_normalizer("full_name")
def _normalize_full_name(value: Any) -> str | None:
    full_name = clean_text(value, max_len=200)
    if not full_name:
        return None
    try:
        return candidate_validation.validate_full_name(full_name)
    except ValueError:
        return None


@register_field_normalizer("primary_email")
def _normalize_primary_email(value: Any) -> str | None:
    if not value:
        return None
    try:
        return candidate_validation.validate_primary_email_format(value)
    except ValueError:
        return None


@register_field_normalizer("secondary_emails")
def _normalize_secondary_emails(value: Any, primary_email: str = "") -> list[str]:
    if not value:
        return []
    seen: set[str] = set()
    out: list[str] = []
    for raw in value:
        try:
            email = candidate_validation.validate_primary_email_format(raw)
        except ValueError:
            continue
        if email == primary_email or email in seen:
            continue
        seen.add(email)
        out.append(email)
    return out


@register_field_normalizer("phone")
def _normalize_phone(value: Any) -> str | None:
    if not value:
        return None
    try:
        return candidate_validation.validate_phone_optional(value)
    except ValueError:
        return None


@register_field_normalizer("linkedin_url")
@register_field_normalizer("github_url")
@register_field_normalizer("portfolio_url")
def _normalize_optional_url(value: Any) -> str | None:
    if not value:
        return None
    try:
        return candidate_validation.normalize_optional_http_url(value)
    except ValueError:
        return None


@register_field_normalizer("years_of_experience")
def _normalize_years_of_experience(value: Any) -> float | None:
    if value in (None, ""):
        return None
    try:
        normalized_years = candidate_validation.validate_years_of_experience_optional(value)
    except ValueError:
        return None
    return float(normalized_years) if normalized_years is not None else None


def _normalize_short_text(value: Any, *, max_len: int) -> str | None:
    return clean_text(value, max_len=max_len)


@register_field_normalizer("current_title")
def _normalize_current_title(value: Any) -> str | None:
    return _normalize_short_text(value, max_len=255)


@register_field_normalizer("current_designation")
def _normalize_current_designation(value: Any) -> str | None:
    return _normalize_short_text(value, max_len=255)


@register_field_normalizer("current_company")
def _normalize_current_company(value: Any) -> str | None:
    return _normalize_short_text(value, max_len=255)


from master.services.location_normalizer import coerce_location_field


@register_field_normalizer("current_location")
def _normalize_current_location(value: Any) -> str | None:
    normalized = coerce_location_field(_normalize_short_text(value, max_len=255))
    return normalized


@register_field_normalizer("industry")
def _normalize_industry(value: Any) -> str | None:
    return _normalize_short_text(value, max_len=255)


@register_field_normalizer("skills")
def _normalize_skills(value: Any) -> list[str]:
    if not value:
        return []
    cleaned: list[str] = []
    seen: set[str] = set()
    for raw in value:
        skill = " ".join(str(raw).strip().split())
        if not skill:
            continue
        key = skill.lower()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append(skill[:100])
    return cleaned[: DEFAULT_RESUME_PARSER_CONFIG.max_normalized_skills]


@register_field_normalizer("education_highlights")
def _normalize_education_highlights(value: Any) -> list[str]:
    return normalize_string_list(value, max_items=15, max_len=255)


@register_field_normalizer("key_achievements")
def _normalize_key_achievements(value: Any) -> list[str]:
    return normalize_string_list(value, max_items=15, max_len=255)


def normalize_autofill_payload(parsed_data: dict[str, Any]) -> dict[str, Any]:
    normalized: dict[str, Any] = {}
    for field_name, normalizer in FIELD_NORMALIZERS.items():
        if field_name == "secondary_emails":
            continue
        value = normalizer(parsed_data.get(field_name))
        if value in (None, "", []):
            continue
        normalized[field_name] = value

    secondary_emails = _normalize_secondary_emails(
        parsed_data.get("secondary_emails"),
        normalized.get("primary_email", ""),
    )
    if secondary_emails:
        normalized["secondary_emails"] = secondary_emails

    return normalized


def validate_resume_upload_security(uploaded_file) -> None:
    """
    Serializer hook for resume upload preflight: extension + configured size cap.
    """
    from core.upload_limits import validate_resume_file_size

    name = getattr(uploaded_file, "name", "") or ""
    if name:
        validate_supported_extension(name)
    validate_resume_file_size(uploaded_file)


def parse_resume_upload(uploaded_file) -> dict[str, Any]:
    """
    Public entry point for resume autofill.

    Delegates to the resume pipeline (Extract -> Rule Parser -> optional Gemini AI
    fallback -> Merge -> Normalize -> Confidence) so callers get the combined
    best-effort result.
    """
    from apps.candidates.services import resume_pipeline  # local import avoids cycle

    return resume_pipeline.run_resume_pipeline(uploaded_file)


def parse_resumes_bulk(files: list) -> list[dict[str, Any]]:
    """
    Run :func:`parse_resume_upload` for each file sequentially.

    One failing file does not abort the batch. Each list item is either
    a success object (``fields`` / ``warnings`` / ``confidence`` / ``source``)
    or a failure with ``ok``/``error`` as documented for the bulk-parse API.
    """
    results: list[dict[str, Any]] = []
    for index, uploaded_file in enumerate(files):
        name = (getattr(uploaded_file, "name", None) or "") or f"file_{index}"
        try:
            payload = parse_resume_upload(uploaded_file)
            results.append(
                {
                    "index": index,
                    "file_name": name,
                    "ok": True,
                    "fields": payload["fields"],
                    "warnings": payload["warnings"],
                    "confidence": payload["confidence"],
                    "field_metadata": payload.get("field_metadata", {}),
                    "diagnostics": payload.get("diagnostics", {}),
                    "source": payload["source"],
                }
            )
        except ResumeParseError as exc:
            results.append(
                {
                    "index": index,
                    "file_name": name,
                    "ok": False,
                    "error": {"code": "PARSE_ERROR", "message": str(exc)},
                }
            )
        except Exception:  # noqa: BLE001 — surface safe message per file
            logger.exception("Unexpected error parsing resume in bulk: %s", name)
            results.append(
                {
                    "index": index,
                    "file_name": name,
                    "ok": False,
                    "error": {
                        "code": "PARSE_ERROR",
                        "message": "Failed to parse this resume. Try another file or add details manually.",
                    },
                }
            )
    return results
