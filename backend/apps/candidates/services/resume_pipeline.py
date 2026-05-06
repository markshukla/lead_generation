"""
Resume Parsing Pipeline
=======================
Orchestrates the end-to-end resume autofill flow:

    1. **Text Extraction** — PDF / DOCX / TXT via ``resume_service``
       (pdfplumber primary, pypdf fallback).
    2. **Rule-based Parsing** — regex + heuristic extraction.
    3. **AI Fallback (Gemini)** — only invoked when rule-based output is weak.
    4. **Merge** — rules win for structured fields (email, phone, URLs);
       AI fills gaps for fuzzy fields (name, title, company, location, skills).
    5. **Normalize** — reuse candidate validators so autofill data is
       immediately acceptable to the create/update serializer.
    6. **Confidence Score** — simple heuristic the frontend can use to
       decide how confidently to pre-fill the form.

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

from apps.candidates.services import ai_parser, resume_service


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

# Tokens that betray a section-header masquerading as a ``full_name``.
# Used by ``_is_suspicious_name`` to force the LLM fallback even when the
# rule parser populated the field with a plausible-looking string.
_SUSPICIOUS_NAME_TOKENS: frozenset[str] = frozenset({
    "professional",
    "personal",
    "work",
    "career",
    "technical",
    "contact",
    "snapshot",
    "summary",
    "profile",
    "objective",
    "experience",
    "education",
    "skills",
    "projects",
    "qualifications",
    "qualification",
    "achievements",
    "certifications",
    "declaration",
    "references",
})

_HONORIFIC_TOKENS: frozenset[str] = frozenset({
    "mr",
    "mrs",
    "ms",
    "miss",
    "dr",
    "prof",
    "capt",
    "captain",
    "lt",
    "lieutenant",
    "col",
    "colonel",
    "maj",
    "major",
    "cmdr",
    "commander",
    "brig",
    "brigadier",
    "gen",
    "general",
    "air",
    "marshal",
})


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
    text = resume_service.extract_resume_text(uploaded_file)
    if not text.strip():
        result = _empty_result([resume_service.NO_READABLE_TEXT_MESSAGE])
        _cache_resume_result(cache_key, result)
        return result

    # 2. Rule-based
    rule_fields = resume_service.parse_candidate_fields_from_text(text)

    # 3. AI fallback (conditional) — only when the operator configured credentials
    # for the selected provider (avoids noisy UI warnings on every weak parse in dev).
    used_llm = False
    llm_attempted = False
    merged = rule_fields
    if _is_weak(rule_fields) and ai_parser.is_provider_configured():
        llm_attempted = True
        llm_fields = ai_parser.parse_with_llm(text)
        if llm_fields:
            used_llm = True
        merged = _merge(rule_fields, llm_fields)

    # 4. Normalize (validators + length caps, reused from rule parser)
    normalized = resume_service.normalize_autofill_payload(merged)

    # 5. Warnings
    warnings: list[str] = []
    if not normalized:
        warnings.append(resume_service.NO_DETAILS_MESSAGE)
    if used_llm:
        warnings.append(resume_service.AI_FALLBACK_USED_MESSAGE)
    elif llm_attempted and ai_parser.is_provider_configured():
        # The pipeline decided the rule output was weak AND the operator has a
        # provider configured with credentials, yet the AI call yielded nothing.
        # Surface this — plus the actual provider error if we have one — so the
        # user isn't left guessing why autofill is thin.
        reason = ai_parser.get_last_error()
        if reason:
            warnings.append(f"{resume_service.AI_FALLBACK_UNAVAILABLE_MESSAGE} Reason: {reason}")
        else:
            warnings.append(resume_service.AI_FALLBACK_UNAVAILABLE_MESSAGE)

    # 6. Confidence
    confidence = _confidence(normalized)

    result = {
        "fields": normalized,
        "warnings": warnings,
        "confidence": confidence,
        "source": {"rules": True, "ai": used_llm, "cv_verified": used_llm},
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
        "source": {"rules": True, "ai": False, "cv_verified": False},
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
    ])
    config_hash = hashlib.sha256(config_signature.encode("utf-8")).hexdigest()[:12]
    return f"resume-parse:{cache_version}:{config_hash}:{file_hash}"


def _is_suspicious_name(value: Any) -> bool:
    """
    ``True`` when ``value`` looks like a resume section heading that the rule
    parser accidentally latched onto (e.g. ``"PROFESSIONAL SNAPSHOT"``).

    Matching is case-insensitive and token-based so that variants like
    ``"Personal Profile"`` or ``"Work Experience"`` all trigger the LLM
    fallback, but a normal human name like ``"Sanjay Gupta"`` does not.
    """
    if not isinstance(value, str) or not value.strip():
        return False
    tokens = [token.lower() for token in value.split() if token]
    if not tokens:
        return False
    return any(token in _SUSPICIOUS_NAME_TOKENS for token in tokens)


def _is_weak(rule_fields: dict[str, Any]) -> bool:
    """
    Rule output is 'weak' (i.e. worth spending an LLM call on) when any of:

    * ``primary_email`` is missing, OR
    * ``full_name`` is missing or suspicious (see :func:`_is_suspicious_name`), OR
    * both ``current_title`` and ``current_company`` are missing, OR
    * fewer than :data:`MIN_FIELDS_FOR_STRONG_RESULT` of the ``CRITICAL_FIELDS``
      are populated.

    The last two conditions catch resumes where rule parsing found the email
    and some stray metadata but missed the actual role/company — the main
    reason the rule-only path produces half-filled autofill forms.
    """
    if not rule_fields:
        return True
    if not rule_fields.get("primary_email"):
        return True
    full_name = rule_fields.get("full_name")
    if not full_name or _is_suspicious_name(full_name):
        return True
    if not rule_fields.get("current_title") and not rule_fields.get("current_company"):
        return True
    populated_critical = sum(
        1 for key in CRITICAL_FIELDS if _is_populated(rule_fields.get(key))
    )
    return populated_critical < MIN_FIELDS_FOR_STRONG_RESULT


def _is_populated(value: Any) -> bool:
    if value is None:
        return False
    if isinstance(value, (str, list, tuple, dict)):
        return bool(value)
    return True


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
        if not _is_populated(value):
            continue

        existing = merged.get(key)

        if key == "skills":
            merged[key] = _union_skills(existing, value)
            continue

        if key == "years_of_experience":
            if _should_prefer_ai_years(existing, value):
                merged[key] = value
            continue

        if key in RULES_PREFERRED_FIELDS:
            if not _is_populated(existing):
                merged[key] = value
            continue

        if key in AI_PREFERRED_FIELDS:
            # A suspicious rule-extracted full_name (e.g. a section header)
            # is treated as empty so the AI can correct it. We intentionally
            # do NOT apply this override to any other field — rule-based
            # values for non-name fields are trusted when populated.
            rule_is_suspicious = key == "full_name" and _is_suspicious_name(existing)
            if not _is_populated(existing) or rule_is_suspicious:
                merged[key] = value
                if (
                    key == "current_title"
                    and not _is_populated(merged.get("current_designation"))
                    and not _is_populated(ai_fields.get("current_designation"))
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
        if not _is_populated(existing):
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


def _coerce_years(value: Any) -> float | None:
    if value in (None, "") or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    try:
        return float(str(value).strip())
    except (TypeError, ValueError):
        return None


def _should_prefer_ai_years(rule_value: Any, ai_value: Any) -> bool:
    """
    Years-of-experience is intentionally explicit-only for now. We only trust
    the deterministic resume parser when the resume itself states experience in
    text (e.g. ``"Experience: 6 years"`` or ``"6 years of experience"``).
    AI guesses are disabled to avoid inflated values like ``30`` on unrelated
    resumes.
    """
    return False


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


def _confidence(fields: dict[str, Any]) -> float:
    """Fraction of the critical fields that were populated, clamped to [0, 1]."""
    if not fields:
        return 0.0
    populated = sum(1 for key in CRITICAL_FIELDS if _is_populated(fields.get(key)))
    return round(populated / len(CRITICAL_FIELDS), 2)
