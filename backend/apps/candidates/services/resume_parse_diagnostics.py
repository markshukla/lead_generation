"""
Structured resume-parse diagnostics for API responses and UI debugging.

Kept separate from ``resume_pipeline`` orchestration so merge/confidence logic
stays focused while clients get a stable debugging envelope.
"""

from __future__ import annotations

import re
from typing import Any

from core.parsing.utils import is_populated

_API_KEY_RE = re.compile(r"AIza[\w-]{10,}")
_ERROR_CODE_RE = re.compile(r'reason:\s*"([^"]+)"', re.IGNORECASE)

WEAK_REASON_LABELS: dict[str, str] = {
    "empty_rule_fields": "Rule parser returned no fields",
    "missing_primary_email": "No email address was found in the resume",
    "missing_full_name": "Rule parser did not extract a candidate name",
    "suspicious_full_name": "Extracted name looks like a resume section heading",
    "strong_parse": "Rule parser result was strong enough to skip AI",
    "insufficient_critical_fields": "Too few critical fields were extracted by rules",
}

CRITICAL_FIELD_LABELS: dict[str, str] = {
    "full_name": "Full name",
    "primary_email": "Email",
    "phone": "Phone",
    "current_title": "Job title",
    "current_company": "Company",
    "skills": "Skills",
    "years_of_experience": "Years of experience",
    "industry": "Industry",
}


def sanitize_error_text(text: str) -> str:
    """Redact API keys and trim noisy provider payloads before returning to clients."""
    if not text:
        return ""
    cleaned = _API_KEY_RE.sub("AIza***REDACTED***", text)
    cleaned = re.sub(r"api_key:[^\s\]]+", "api_key:***REDACTED***", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()


def classify_llm_error(raw_error: str) -> dict[str, str] | None:
    if not raw_error:
        return None

    detail = sanitize_error_text(raw_error)
    upper = detail.upper()
    code_match = _ERROR_CODE_RE.search(detail)
    extracted_code = code_match.group(1) if code_match else ""

    if "CONSUMER_SUSPENDED" in upper or "HAS BEEN SUSPENDED" in upper:
        return {
            "code": extracted_code or "CONSUMER_SUSPENDED",
            "title": "Gemini API key suspended",
            "message": (
                "Google suspended this Gemini API key. Create a new key in Google AI Studio, "
                "update GEMINI_API_KEY in .env, and restart the backend."
            ),
            "detail": detail[:500],
        }
    if "GEMINI_API_KEY NOT SET" in upper or "API KEY" in upper and "NOT SET" in upper:
        return {
            "code": "API_KEY_MISSING",
            "title": "Gemini API key not configured",
            "message": "Set GEMINI_API_KEY in .env and restart the backend to enable AI name extraction.",
            "detail": detail[:500],
        }
    if "QUOTA" in upper or "RESOURCE_EXHAUSTED" in upper:
        return {
            "code": extracted_code or "QUOTA_EXCEEDED",
            "title": "Gemini quota exceeded",
            "message": "Gemini API quota is exhausted. Check billing/limits in Google AI Studio or try again later.",
            "detail": detail[:500],
        }
    if "NOT FOUND" in upper and ("MODEL" in upper or "404" in upper):
        return {
            "code": extracted_code or "MODEL_NOT_FOUND",
            "title": "Gemini model not found",
            "message": "The configured RESUME_LLM_MODEL is unavailable. Check model name in .env and restart.",
            "detail": detail[:500],
        }
    if "PERMISSIONDENIED" in upper or "PERMISSION DENIED" in upper or "403" in detail:
        return {
            "code": extracted_code or "PERMISSION_DENIED",
            "title": "Gemini permission denied",
            "message": "Gemini rejected the request. Verify GEMINI_API_KEY, billing, and model access.",
            "detail": detail[:500],
        }
    if "DEADLINEEXCEEDED" in upper or "TIMEOUT" in upper:
        return {
            "code": extracted_code or "TIMEOUT",
            "title": "Gemini request timed out",
            "message": "Gemini took too long to respond. Retry or increase RESUME_LLM_TIMEOUT_SECONDS.",
            "detail": detail[:500],
        }
    if "GOOGLE-GENERATIVEAI IS NOT INSTALLED" in upper:
        return {
            "code": "PROVIDER_NOT_INSTALLED",
            "title": "Gemini SDK not installed",
            "message": "Install google-generativeai in the backend environment or set RESUME_LLM_PROVIDER=none.",
            "detail": detail[:500],
        }

    return {
        "code": extracted_code or "LLM_ERROR",
        "title": "AI resume parsing failed",
        "message": "Gemini fallback did not return candidate fields. See detail for the provider error.",
        "detail": detail[:500],
    }


def build_parse_diagnostics(
    *,
    rule_fields: dict[str, Any],
    normalized_fields: dict[str, Any],
    critical_fields: tuple[str, ...],
    is_weak: bool,
    weak_reason: str,
    llm_configured: bool,
    llm_attempted: bool,
    llm_succeeded: bool,
    llm_provider: str,
    llm_error_raw: str,
    confidence: float,
    confidence_breakdown: dict[str, float],
) -> dict[str, Any]:
    extracted_by_rules = sorted(key for key in rule_fields if is_populated(rule_fields.get(key)))
    missing_critical = [
        key
        for key in critical_fields
        if not is_populated(normalized_fields.get(key))
    ]
    llm_error = classify_llm_error(llm_error_raw) if llm_attempted and not llm_succeeded and llm_error_raw else None

    llm_block: dict[str, Any] = {
        "configured": llm_configured,
        "attempted": llm_attempted,
        "succeeded": llm_succeeded,
        "provider": llm_provider if llm_configured else None,
        "skip_reason": None if is_weak or llm_attempted else weak_reason,
        "error": llm_error,
    }

    extracted_labels = [CRITICAL_FIELD_LABELS.get(key, key) for key in extracted_by_rules]
    missing_labels = [CRITICAL_FIELD_LABELS.get(key, key) for key in missing_critical]

    summary_parts: list[str] = []
    if extracted_by_rules:
        summary_parts.append(
            f"Rules extracted {len(extracted_by_rules)} field(s): {', '.join(extracted_labels)}."
        )
    else:
        summary_parts.append("Rules did not extract any fields.")

    if missing_critical:
        summary_parts.append(f"Missing critical fields: {', '.join(missing_labels)}.")

    if is_weak and llm_configured and llm_attempted and llm_succeeded:
        summary_parts.append("AI fallback filled missing fields.")
    elif is_weak and llm_configured and llm_attempted and not llm_succeeded:
        if llm_error:
            summary_parts.append(f"AI fallback failed: {llm_error['title']}.")
        else:
            summary_parts.append("AI fallback was called but returned no usable fields.")
    elif is_weak and not llm_configured:
        summary_parts.append("AI fallback skipped because Gemini is not configured.")
    elif not is_weak:
        summary_parts.append("Parse was strong enough; AI fallback was not needed.")

    user_message = build_user_message(
        missing_critical=missing_critical,
        llm_attempted=llm_attempted,
        llm_succeeded=llm_succeeded,
        llm_configured=llm_configured,
        llm_error=llm_error,
        confidence=confidence,
    )

    return {
        "parse_strength": "weak" if is_weak else "strong",
        "weak_reason": weak_reason if is_weak else None,
        "weak_reason_label": WEAK_REASON_LABELS.get(weak_reason, weak_reason) if is_weak else None,
        "llm": llm_block,
        "extracted_by_rules": extracted_by_rules,
        "missing_critical_fields": missing_critical,
        "confidence_breakdown": confidence_breakdown,
        "confidence_percent": round(confidence * 100),
        "summary": " ".join(summary_parts),
        "user_message": user_message,
    }


def build_user_message(
    *,
    missing_critical: list[str],
    llm_attempted: bool,
    llm_succeeded: bool,
    llm_configured: bool,
    llm_error: dict[str, str] | None,
    confidence: float,
) -> str:
    if not missing_critical and confidence >= 0.75:
        return "Resume parsed successfully. Review the suggested details before saving."

    if "full_name" in missing_critical:
        if llm_attempted and not llm_succeeded and llm_error:
            return (
                f"Name could not be extracted. {llm_error['message']} "
                f"(Confidence: {round(confidence * 100)}%.)"
            )
        if llm_attempted and not llm_succeeded:
            return (
                "Name could not be extracted. AI fallback ran but returned no result. "
                f"Check GEMINI_API_KEY and restart the server. (Confidence: {round(confidence * 100)}%.)"
            )
        if not llm_configured:
            return (
                "Name could not be extracted and AI fallback is not configured. "
                "Set GEMINI_API_KEY or enter the name manually."
            )
        return "Name could not be extracted from this resume. Enter it manually or retry after fixing AI config."

    if missing_critical:
        return (
            f"Partial parse completed (confidence {round(confidence * 100)}%). "
            "Review missing fields before saving."
        )

    return "Resume parsed. Review the suggested details before saving."


def build_actionable_warning(
    *,
    llm_attempted: bool,
    llm_succeeded: bool,
    llm_error_raw: str,
    fallback_unavailable_message: str,
) -> str | None:
    if llm_succeeded or not llm_attempted:
        return None

    llm_error = classify_llm_error(llm_error_raw)
    if llm_error:
        return f"{llm_error['title']}: {llm_error['message']}"
    if llm_error_raw:
        return f"{fallback_unavailable_message} Reason: {sanitize_error_text(llm_error_raw)}"
    return fallback_unavailable_message
