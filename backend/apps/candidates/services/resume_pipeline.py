"""
Resume Parsing Pipeline
=======================
Orchestrates the end-to-end resume autofill flow:

    1. **Text Extraction** — PDF / DOCX / TXT via ``resume_parser``
       (pdfplumber primary, pypdf fallback).
    2. **Rule-based Parsing** — regex + heuristic extraction.
    3. **AI Fallback (Gemini)** — only invoked when rule-based output is weak.
    4. **Merge** — rules win for structured fields (email, phone, URLs);
       AI fills gaps for fuzzy fields (name, title, company, location, skills).
    5. **Normalize** — reuse candidate validators so autofill data is
       immediately acceptable to the create/update serializer.
    6. **Confidence Score** — quality-aware heuristic (completeness + validity)
       the frontend can use to decide how confidently to pre-fill the form.

Keeping this orchestration in its own module lets us unit-test the merge /
confidence logic independently of the (slow) LLM call.
"""

from __future__ import annotations

import copy
import hashlib
import logging
import re
from typing import Any

from django.conf import settings
from django.core.cache import cache

from apps.candidates import candidate_validation
from apps.candidates.services import resume_parser, resume_service
from apps.candidates.services.resume_parse_diagnostics import (
    build_actionable_warning,
    build_parse_diagnostics,
)
from core.ai import get_last_error, is_provider_configured, parse_resume_with_llm
from core.parsing.config_loader import load_resume_section_headers
from core.parsing.name_normalization import NAME_PREFIX_TOKENS
from core.parsing.utils import is_populated


logger = logging.getLogger(__name__)


RULES_PREFERRED_FIELDS: frozenset[str] = frozenset({
    "primary_email",
    "secondary_emails",
    "phone",
    "linkedin_url",
    "github_url",
    "portfolio_url",
    "years_of_experience",
})

AI_PREFERRED_FIELDS: frozenset[str] = frozenset({
    "full_name",
    "current_title",
    "current_designation",
    "current_company",
    "current_location",
    "industry",
    "skills",
    "education_highlights",
    "key_achievements",
})

CRITICAL_FIELDS: tuple[str, ...] = (
    "full_name",
    "primary_email",
    "phone",
    "current_title",
    "current_company",
    "skills",
    "years_of_experience",
    "industry",
)

MIN_FIELDS_FOR_STRONG_RESULT = 3

_FIELD_METADATA_KEYS: tuple[str, ...] = (
    "full_name",
    "primary_email",
    "phone",
    "current_title",
    "current_company",
    "skills",
)

_SUSPICIOUS_NAME_TOKENS = load_resume_section_headers()["suspicious_name_tokens"]

_HONORIFIC_TOKENS: frozenset[str] = NAME_PREFIX_TOKENS


def run_resume_pipeline(uploaded_file) -> dict[str, Any]:
    """
    Run the full autofill pipeline and return::

        {
            "fields": {...normalized fields...},
            "warnings": [...user-facing strings...],
            "confidence": 0.0..1.0,
            "source": {"rules": True, "ai": bool},
        }

    Never raises for expected conditions; ``ResumeParseError`` still propagates
    for truly unsupported file types so the DRF view can return a clean 400.
    """
    cache_key = _build_resume_cache_key(uploaded_file)
    if cache_key:
        cached = cache.get(cache_key)
        if isinstance(cached, dict):
            return copy.deepcopy(cached)

    # 1. Extraction
    text = resume_parser.extract_resume_text(uploaded_file)
    if not text.strip():
        result = _empty_result([resume_service.NO_READABLE_TEXT_MESSAGE])
        _cache_resume_result(cache_key, result)
        return result

    # 2. Rule-based
    rule_fields = resume_parser.parse_candidate_fields_from_text(text)
    logger.debug(
        "resume_parse rule_fields=%s",
        {key: rule_fields.get(key) for key in sorted(rule_fields)},
    )

    # 3. AI fallback (conditional) — only when the operator configured credentials
    # for the selected provider (avoids noisy UI warnings on every weak parse in dev).
    used_llm = False
    llm_attempted = False
    llm_fields: dict[str, Any] = {}
    merged = rule_fields
    is_weak, weak_reason = evaluate_parse_strength(rule_fields)
    llm_configured = is_provider_configured()
    logger.debug(
        "resume_parse strength weak=%s reason=%s llm_configured=%s",
        is_weak,
        weak_reason,
        llm_configured,
    )
    if is_weak and llm_configured:
        llm_attempted = True
        llm_fields = parse_resume_with_llm(text)
        if llm_fields:
            used_llm = True
            logger.debug(
                "resume_parse llm_fields=%s",
                {key: llm_fields.get(key) for key in sorted(llm_fields)},
            )
        merged = _merge(rule_fields, llm_fields)
        logger.debug(
            "resume_parse merge_decisions=%s",
            _merge_source_summary(rule_fields, llm_fields, merged),
        )
    elif not is_weak:
        logger.debug("resume_parse llm_skipped reason=%s", weak_reason)

    # 4. Normalize (validators + length caps, reused from rule parser)
    normalized = resume_service.normalize_autofill_payload(merged)

    # 5. Warnings
    warnings: list[str] = []
    if not normalized:
        warnings.append(resume_service.NO_DETAILS_MESSAGE)
    if used_llm:
        warnings.append(resume_service.AI_FALLBACK_USED_MESSAGE)
    elif llm_attempted and is_provider_configured():
        actionable = build_actionable_warning(
            llm_attempted=llm_attempted,
            llm_succeeded=used_llm,
            llm_error_raw=get_last_error(),
            fallback_unavailable_message=resume_service.AI_FALLBACK_UNAVAILABLE_MESSAGE,
        )
        if actionable:
            warnings.append(actionable)

    # 6. Confidence
    confidence = _confidence(normalized)
    confidence_breakdown = _confidence_breakdown(normalized)
    field_metadata = _build_field_metadata(
        normalized,
        rule_fields=rule_fields,
        ai_fields=llm_fields,
    )
    llm_provider = str(getattr(settings, "RESUME_LLM_PROVIDER", "") or "").strip() or "none"
    diagnostics = build_parse_diagnostics(
        rule_fields=rule_fields,
        normalized_fields=normalized,
        critical_fields=CRITICAL_FIELDS,
        is_weak=is_weak,
        weak_reason=weak_reason,
        llm_configured=llm_configured,
        llm_attempted=llm_attempted,
        llm_succeeded=used_llm,
        llm_provider=llm_provider,
        llm_error_raw=get_last_error() if llm_attempted and not used_llm else "",
        confidence=confidence,
        confidence_breakdown=confidence_breakdown,
    )

    result = {
        "fields": normalized,
        "warnings": warnings,
        "confidence": confidence,
        "field_metadata": field_metadata,
        "diagnostics": diagnostics,
        "source": {
            "rules": True,
            "ai": used_llm,
            "ai_attempted": llm_attempted,
            "llm_configured": llm_configured,
            "cv_verified": used_llm,
        },
        "raw_text": text,
    }
    _cache_resume_result(cache_key, result)
    return result


# ----------------------------------------------------------------------------
# Helpers
# ----------------------------------------------------------------------------

def _empty_result(warnings: list[str]) -> dict[str, Any]:
    return {
        "fields": {},
        "warnings": warnings,
        "confidence": 0.0,
        "field_metadata": {},
        "diagnostics": {
            "parse_strength": "weak",
            "weak_reason": "empty_rule_fields",
            "weak_reason_label": "No candidate details were detected",
            "llm": {
                "configured": is_provider_configured(),
                "attempted": False,
                "succeeded": False,
                "provider": None,
                "skip_reason": "empty_rule_fields",
                "error": None,
            },
            "extracted_by_rules": [],
            "missing_critical_fields": list(CRITICAL_FIELDS),
            "confidence_breakdown": {key: 0.0 for key in CRITICAL_FIELDS},
            "confidence_percent": 0,
            "summary": " ".join(warnings) if warnings else "No candidate details were detected.",
            "user_message": warnings[0] if warnings else "No candidate details were detected from this resume.",
        },
        "source": {
            "rules": True,
            "ai": False,
            "ai_attempted": False,
            "llm_configured": is_provider_configured(),
            "cv_verified": False,
        },
    }


def _cache_resume_result(cache_key: str | None, result: dict[str, Any]) -> None:
    if not cache_key:
        return
    ttl = int(getattr(settings, "RESUME_PARSE_CACHE_TTL_SECONDS", 3600) or 3600)
    cache.set(cache_key, copy.deepcopy(result), ttl)


def _build_resume_cache_key(uploaded_file: Any) -> str | None:
    """
    Build a stable cache key for identical uploads under the current parser/LLM
    configuration. Returns ``None`` when the upload cannot be read or rewound.
    """
    if not hasattr(uploaded_file, "read"):
        return None

    current_pos = None
    if hasattr(uploaded_file, "tell"):
        try:
            current_pos = uploaded_file.tell()
        except Exception:  # noqa: BLE001 - cache is best-effort only
            current_pos = None

    try:
        if hasattr(uploaded_file, "seek"):
            uploaded_file.seek(0)
        payload = uploaded_file.read()
    except Exception:  # noqa: BLE001 - cache is best-effort only
        return None
    finally:
        if current_pos is not None and hasattr(uploaded_file, "seek"):
            try:
                uploaded_file.seek(current_pos)
            except Exception:  # noqa: BLE001 - cache is best-effort only
                pass

    if isinstance(payload, str):
        payload_bytes = payload.encode("utf-8")
    elif isinstance(payload, bytes):
        payload_bytes = payload
    else:
        return None

    file_hash = hashlib.sha256(payload_bytes).hexdigest()
    cache_version = getattr(settings, "RESUME_PARSE_CACHE_VERSION", "v1")
    config_signature = "|".join([
        str(getattr(settings, "RESUME_LLM_PROVIDER", "")),
        str(getattr(settings, "RESUME_LLM_MODEL", "")),
        str(getattr(settings, "RESUME_LLM_FALLBACK_MODEL", "")),
        str(getattr(settings, "RESUME_LLM_MAX_INPUT_CHARS", "")),
        "weak-missing-name-v2",
        "name-normalization-v1",
        "parse-diagnostics-v1",
        "company-present-lookback-v2",
    ])
    config_hash = hashlib.sha256(config_signature.encode("utf-8")).hexdigest()[:12]
    return f"resume-parse:{cache_version}:{config_hash}:{file_hash}"


_RANK_NAME_TOKENS: frozenset[str] = frozenset({
    "air",
    "marshal",
    "wing",
    "commander",
})


def _is_suspicious_name(value: Any) -> bool:
    """
    ``True`` when ``value`` looks like a resume section heading that the rule
    parser accidentally latched onto (e.g. ``"PROFESSIONAL SNAPSHOT"``).

    Honorific / rank tokens (Colonel, Air Marshal, …) are ignored.
    """
    if not isinstance(value, str) or not value.strip():
        return False
    tokens = [token.lower().strip(".") for token in value.split() if token]
    if not tokens:
        return False
    content_tokens = [
        token
        for token in tokens
        if token not in _HONORIFIC_TOKENS and token not in _RANK_NAME_TOKENS
    ]
    if not content_tokens:
        return False
    return any(token in _SUSPICIOUS_NAME_TOKENS for token in content_tokens)


def evaluate_parse_strength(rule_fields: dict[str, Any]) -> tuple[bool, str]:
    """
    Decide whether rule output is weak enough to invoke the LLM fallback.

    Returns ``(is_weak, reason_code)`` for structured logging and tests.
    """
    if not rule_fields:
        return True, "empty_rule_fields"
    if not rule_fields.get("primary_email"):
        return True, "missing_primary_email"

    full_name = rule_fields.get("full_name")
    if not is_populated(full_name):
        return True, "missing_full_name"
    if _is_suspicious_name(full_name):
        return True, "suspicious_full_name"

    populated_critical = sum(
        1 for key in CRITICAL_FIELDS if is_populated(rule_fields.get(key))
    )
    if populated_critical >= MIN_FIELDS_FOR_STRONG_RESULT:
        return False, "strong_parse"

    return True, "insufficient_critical_fields"


def _is_weak(rule_fields: dict[str, Any]) -> bool:
    """
    Rule output is 'weak' (LLM-worthy) when critical contact/content is missing.

    Missing ``full_name`` is **always** weak — email + phone + skills alone must
    not skip Gemini. Missing ``current_title`` / ``current_company`` alone does
    **not** trigger the LLM when name and other critical fields are present.
    """
    is_weak, _reason = evaluate_parse_strength(rule_fields)
    return is_weak


def _merge(rule_fields: dict[str, Any], ai_fields: dict[str, Any]) -> dict[str, Any]:
    """
    Combine rule and AI outputs.

    * ``RULES_PREFERRED_FIELDS`` (email, phone, URLs, years) — rule wins if
      populated, AI only fills the gap when rule was empty.
    * ``AI_PREFERRED_FIELDS`` (name, title, company, location, skills) — AI
      wins only when rule was empty; a non-empty rule value is never
      overwritten (rule parser is deterministic and auditable).
    * Skills are set-unioned with rule skills taking first-seen precedence
      so we don't lose AI-detected skills that the rule keyword list missed.
    """
    if not ai_fields:
        return dict(rule_fields)

    merged = dict(rule_fields)

    for key, value in ai_fields.items():
        if not is_populated(value):
            continue

        existing = merged.get(key)

        if key == "skills":
            merged[key] = _union_skills(existing, value)
            continue

        if key == "years_of_experience":
            # Experience is rules-only; never accept AI guesses for this field.
            continue

        if key in RULES_PREFERRED_FIELDS:
            if not is_populated(existing):
                merged[key] = value
            continue

        if key in AI_PREFERRED_FIELDS:
            # A suspicious rule-extracted full_name (e.g. a section header)
            # is treated as empty so the AI can correct it. We intentionally
            # do NOT apply this override to any other field — rule-based
            # values for non-name fields are trusted when populated.
            rule_is_suspicious = key == "full_name" and _is_suspicious_name(existing)
            if not is_populated(existing) or rule_is_suspicious:
                merged[key] = value
                if (
                    key == "current_title"
                    and not is_populated(merged.get("current_designation"))
                    and not is_populated(ai_fields.get("current_designation"))
                ):
                    merged["current_designation"] = value
                continue
            if key == "full_name" and _is_honorific_name_upgrade(existing, value):
                merged[key] = value
                continue
            if key == "current_designation" and _is_placeholder_designation(existing, merged):
                merged[key] = value
                continue
            continue

        # Unknown keys: only fill if rule didn't populate them.
        if not is_populated(existing):
            merged[key] = value

    return merged


def _union_skills(rule_skills: Any, ai_skills: Any) -> list[str]:
    combined: list[str] = []
    seen: set[str] = set()
    for source in (rule_skills, ai_skills):
        if not isinstance(source, list):
            continue
        for skill in source:
            if not isinstance(skill, str):
                continue
            trimmed = skill.strip()
            if not trimmed:
                continue
            key = trimmed.lower()
            if key in seen:
                continue
            seen.add(key)
            combined.append(trimmed)
    return combined


def _is_honorific_name_upgrade(rule_name: Any, ai_name: Any) -> bool:
    """
    Allow AI to preserve a legitimate honorific/rank prefix when the rule parser
    found the same base name without it, e.g. ``"Sanjay Gupta"`` ->
    ``"Colonel Sanjay Gupta"``.
    """
    if not isinstance(rule_name, str) or not isinstance(ai_name, str):
        return False
    rule_tokens = [token.lower() for token in re.findall(r"[A-Za-z]+", rule_name)]
    ai_tokens = [token.lower() for token in re.findall(r"[A-Za-z]+", ai_name)]
    if not rule_tokens or len(ai_tokens) <= len(rule_tokens):
        return False
    if ai_tokens[-len(rule_tokens):] != rule_tokens:
        return False
    prefix_tokens = ai_tokens[: len(ai_tokens) - len(rule_tokens)]
    return bool(prefix_tokens) and all(token in _HONORIFIC_TOKENS for token in prefix_tokens)


def _is_placeholder_designation(existing: Any, merged_fields: dict[str, Any]) -> bool:
    """
    Rule parsing often copies ``current_title`` into ``current_designation`` when
    it cannot infer a distinct formal designation. If AI later provides an
    explicit designation, prefer it over that placeholder mirror.
    """
    current_title = merged_fields.get("current_title")
    return _text_key(existing) != "" and _text_key(existing) == _text_key(current_title)


def _text_key(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    return " ".join(re.findall(r"[A-Za-z0-9]+", value.lower()))


def _resolve_field_source(
    key: str,
    merged_value: Any,
    *,
    rule_fields: dict[str, Any],
    ai_fields: dict[str, Any],
) -> str:
    rule_value = rule_fields.get(key)
    ai_value = ai_fields.get(key)
    merged_key = _text_key(merged_value)

    if key == "skills":
        rule_skills = _meaningful_skills(rule_value)
        ai_skills = _meaningful_skills(ai_value)
        if ai_skills and not rule_skills:
            return "ai"
        if rule_skills:
            return "rules"
        if ai_skills:
            return "ai"
        return "unknown"

    if key == "full_name" and _is_suspicious_name(rule_value) and is_populated(ai_value):
        return "ai"
    if is_populated(rule_value) and _text_key(rule_value) == merged_key:
        if not (key == "full_name" and _is_suspicious_name(rule_value)):
            return "rules"
    if is_populated(ai_value) and _text_key(ai_value) == merged_key:
        return "ai"
    if is_populated(rule_value):
        return "rules"
    if is_populated(ai_value):
        return "ai"
    return "unknown"


def _merge_source_summary(
    rule_fields: dict[str, Any],
    ai_fields: dict[str, Any],
    merged_fields: dict[str, Any],
) -> dict[str, str]:
    summary: dict[str, str] = {}
    for key in sorted(set(rule_fields) | set(ai_fields) | set(merged_fields)):
        if not is_populated(merged_fields.get(key)):
            continue
        summary[key] = _resolve_field_source(
            key,
            merged_fields.get(key),
            rule_fields=rule_fields,
            ai_fields=ai_fields,
        )
    return summary


def _build_field_metadata(
    fields: dict[str, Any],
    *,
    rule_fields: dict[str, Any],
    ai_fields: dict[str, Any],
) -> dict[str, dict[str, Any]]:
    metadata: dict[str, dict[str, Any]] = {}
    for key in _FIELD_METADATA_KEYS:
        value = fields.get(key)
        if not is_populated(value):
            continue
        source = _resolve_field_source(
            key,
            value,
            rule_fields=rule_fields,
            ai_fields=ai_fields,
        )
        metadata[key] = {
            "value": value,
            "source": source,
            "confidence": _score_critical_field(key, value, fields),
        }
    return metadata


# ----------------------------------------------------------------------------
# Quality-aware confidence scoring (deterministic; no I/O or AI)
# ----------------------------------------------------------------------------

_CONFIDENCE_FULL = 1.0
_CONFIDENCE_PARTIAL = 0.35
_CONFIDENCE_LOW = 0.2
_CONFIDENCE_ZERO = 0.0
_MAX_CONSISTENCY_PENALTY = 0.15
_PENALTY_TITLE_EQUALS_COMPANY = 0.05
_PENALTY_BOTH_HEADER_LIKE = 0.05
_PENALTY_INVALID_YEARS = 0.05
_PENALTY_MEANINGLESS_SKILLS = 0.05
_NOISE_SYMBOL_RATIO_THRESHOLD = 0.4
_MIN_MEANINGFUL_SKILL_LEN = 3
_MIN_NOISE_CHECK_LEN = 4
_MIN_ALPHA_CHARS = 2

_LOW_QUALITY_PLACEHOLDERS: frozenset[str] = frozenset({
    "n/a",
    "na",
    "none",
    "null",
    "unknown",
    "not available",
    "experience",
    "professional summary",
    "resume",
    "cv",
    "summary",
    "skills",
    "objective",
    "profile",
})


def _normalize_text_key(value: Any) -> str:
    return _text_key(value)


def _is_placeholder_text(value: Any) -> bool:
    if not isinstance(value, str) or not value.strip():
        return False
    normalized = " ".join(value.lower().split())
    if normalized in _LOW_QUALITY_PLACEHOLDERS:
        return True
    tokens = re.findall(r"[a-z]+", normalized)
    return bool(tokens) and all(token in _LOW_QUALITY_PLACEHOLDERS for token in tokens)


def _is_noisy_text(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    stripped = value.strip()
    if not stripped:
        return False
    alpha_chars = sum(ch.isalpha() for ch in stripped)
    if alpha_chars < _MIN_ALPHA_CHARS:
        return True
    if len(stripped) >= _MIN_NOISE_CHECK_LEN:
        non_alnum = sum(not ch.isalnum() and not ch.isspace() for ch in stripped)
        if non_alnum / len(stripped) > _NOISE_SYMBOL_RATIO_THRESHOLD:
            return True
    return False


def _is_section_header_like(value: Any) -> bool:
    """
    Lightweight section-heading check for confidence scoring only.

    Intentionally simplified mirror of resume_parser section-header heuristics —
    not a full duplicate of parser logic.
    """
    if not isinstance(value, str) or not value.strip():
        return False
    if _is_placeholder_text(value):
        return True
    tokens = [token.lower() for token in re.findall(r"[A-Za-z]+", value) if token]
    if any(token in _SUSPICIOUS_NAME_TOKENS for token in tokens):
        return True
    if value.isupper() and len(tokens) == 2:
        return any(token in _SUSPICIOUS_NAME_TOKENS for token in tokens)
    return False


def _is_meaningful_skill(skill: str) -> bool:
    trimmed = skill.strip()
    if len(trimmed) < _MIN_MEANINGFUL_SKILL_LEN:
        return False
    if not re.search(r"[A-Za-z0-9]", trimmed):
        return False
    return not _is_placeholder_text(trimmed)


def _meaningful_skills(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [skill for skill in value if isinstance(skill, str) and _is_meaningful_skill(skill)]


def _score_email(value: Any) -> float:
    if not is_populated(value):
        return _CONFIDENCE_ZERO
    if not isinstance(value, str):
        return _CONFIDENCE_PARTIAL
    email = value.strip().lower()
    if not email:
        return _CONFIDENCE_ZERO
    try:
        candidate_validation.validate_primary_email_format(email)
    except ValueError:
        return _CONFIDENCE_PARTIAL
    return _CONFIDENCE_FULL


def _score_phone(value: Any) -> float:
    if not is_populated(value):
        return _CONFIDENCE_ZERO
    if not isinstance(value, str):
        return _CONFIDENCE_PARTIAL
    try:
        candidate_validation.validate_phone_optional(value)
    except ValueError:
        return _CONFIDENCE_PARTIAL
    return _CONFIDENCE_FULL


def _score_full_name(value: Any) -> float:
    if not is_populated(value):
        return _CONFIDENCE_ZERO
    if not isinstance(value, str):
        return _CONFIDENCE_PARTIAL
    if _is_suspicious_name(value) or _is_placeholder_text(value) or _is_noisy_text(value):
        return _CONFIDENCE_LOW
    try:
        candidate_validation.validate_full_name(value)
    except ValueError:
        return _CONFIDENCE_PARTIAL
    return _CONFIDENCE_FULL


def _score_text_field(value: Any) -> float:
    if not is_populated(value):
        return _CONFIDENCE_ZERO
    if not isinstance(value, str) or not value.strip():
        return _CONFIDENCE_LOW
    if _is_placeholder_text(value) or _is_noisy_text(value) or _is_section_header_like(value):
        return _CONFIDENCE_LOW
    return _CONFIDENCE_FULL


def _score_skills(value: Any) -> float:
    if not is_populated(value):
        return _CONFIDENCE_ZERO
    meaningful = _meaningful_skills(value)
    if len(meaningful) >= 2:
        return _CONFIDENCE_FULL
    if len(meaningful) == 1:
        return _CONFIDENCE_PARTIAL
    return _CONFIDENCE_LOW


def _score_years(value: Any) -> float:
    if not is_populated(value):
        return _CONFIDENCE_ZERO
    try:
        candidate_validation.validate_years_of_experience_optional(value)
    except ValueError:
        return _CONFIDENCE_LOW
    return _CONFIDENCE_FULL


def _score_critical_field(key: str, value: Any, _fields: dict[str, Any]) -> float:
    scorers = {
        "full_name": _score_full_name,
        "primary_email": _score_email,
        "phone": _score_phone,
        "current_title": _score_text_field,
        "current_company": _score_text_field,
        "skills": _score_skills,
        "years_of_experience": _score_years,
        "industry": _score_text_field,
    }
    scorer = scorers.get(key)
    if scorer is None:
        return _CONFIDENCE_ZERO
    return scorer(value)


def _consistency_penalty(fields: dict[str, Any]) -> float:
    penalty = _CONFIDENCE_ZERO

    title = fields.get("current_title")
    company = fields.get("current_company")
    title_key = _normalize_text_key(title)
    company_key = _normalize_text_key(company)
    if title_key and title_key == company_key:
        penalty += _PENALTY_TITLE_EQUALS_COMPANY
    if _is_section_header_like(title) and _is_section_header_like(company):
        penalty += _PENALTY_BOTH_HEADER_LIKE

    years = fields.get("years_of_experience")
    if is_populated(years):
        try:
            candidate_validation.validate_years_of_experience_optional(years)
        except ValueError:
            penalty += _PENALTY_INVALID_YEARS

    skills = fields.get("skills")
    if is_populated(skills) and not _meaningful_skills(skills):
        penalty += _PENALTY_MEANINGLESS_SKILLS

    return min(penalty, _MAX_CONSISTENCY_PENALTY)


def _confidence_breakdown(fields: dict[str, Any]) -> dict[str, float]:
    return {
        key: _score_critical_field(key, fields.get(key), fields)
        for key in CRITICAL_FIELDS
    }


def _confidence(fields: dict[str, Any]) -> float:
    """Quality-aware confidence from critical field scores minus consistency penalties."""
    if not fields:
        return _CONFIDENCE_ZERO
    scores = [_score_critical_field(key, fields.get(key), fields) for key in CRITICAL_FIELDS]
    raw = sum(scores) / len(CRITICAL_FIELDS)
    adjusted = raw - _consistency_penalty(fields)
    return round(min(_CONFIDENCE_FULL, max(_CONFIDENCE_ZERO, adjusted)), 2)
