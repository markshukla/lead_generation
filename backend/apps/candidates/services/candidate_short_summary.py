"""
Generate and persist a report-friendly short summary for a candidate.

Phase 1 uses only: years_of_experience, skills, current_title, current_company,
and resume_raw_text. AI is preferred when configured; rules fill gaps on failure.
"""

from __future__ import annotations

import json
import logging
import re
from decimal import Decimal
from typing import Any

from django.db import transaction
from apps.candidates.models import Candidate
from core.ai.gemini_client import GeminiCallError, configure_gemini_api, generate_json_content

logger = logging.getLogger(__name__)

SUMMARY_INPUT_FIELDS: frozenset[str] = frozenset({
    "years_of_experience",
    "skills",
    "current_title",
    "current_company",
    "resume_raw_text",
})

MAX_CORE_SKILLS = 15
MAX_RESUME_SNIPPET_CHARS = 12_000
MAX_SUMMARY_CHARS = 500


def has_short_summary_inputs(candidate: Candidate) -> bool:
    if candidate.years_of_experience is not None:
        return True
    if (candidate.current_title or "").strip():
        return True
    if (candidate.current_company or "").strip():
        return True
    if candidate.skills and any(str(s).strip() for s in candidate.skills):
        return True
    if (candidate.resume_raw_text or "").strip():
        return True
    return False


def summary_inputs_changed_on_update(
    validated_data: dict,
    *,
    resume_updated: bool,
) -> bool:
    if resume_updated:
        return True
    return bool(SUMMARY_INPUT_FIELDS.intersection(validated_data))


def build_summary_input_payload(candidate: Candidate) -> dict[str, Any]:
    skills = [
        str(s).strip()
        for s in (candidate.skills or [])
        if str(s).strip()
    ][:MAX_CORE_SKILLS]
    raw = (candidate.resume_raw_text or "").strip()
    if len(raw) > MAX_RESUME_SNIPPET_CHARS:
        raw = raw[:MAX_RESUME_SNIPPET_CHARS]
    yoe = candidate.years_of_experience
    if isinstance(yoe, Decimal):
        yoe = float(yoe)
    return {
        "years_of_experience": yoe,
        "skills": skills,
        "current_title": (candidate.current_title or "").strip(),
        "current_company": (candidate.current_company or "").strip(),
        "resume_raw_text": raw,
    }


def _normalize_summary_text(text: str | None) -> str | None:
    if not text:
        return None
    cleaned = re.sub(r"\s+", " ", str(text).strip())
    if not cleaned:
        return None
    if len(cleaned) > MAX_SUMMARY_CHARS:
        cleaned = cleaned[: MAX_SUMMARY_CHARS - 1].rstrip() + "…"
    return cleaned


def build_rules_short_summary(candidate: Candidate) -> str | None:
    """Deterministic one- or two-line summary from structured fields only."""
    payload = build_summary_input_payload(candidate)
    title = payload["current_title"]
    company = payload["current_company"]
    yoe = payload["years_of_experience"]
    skills = payload["skills"]

    parts: list[str] = []
    if title and company:
        parts.append(f"{title} at {company}")
    elif title:
        parts.append(title)
    elif company:
        parts.append(f"Currently at {company}")

    if yoe is not None:
        exp = f"{yoe:g} years of experience" if isinstance(yoe, (int, float)) else f"{yoe} years of experience"
        if parts:
            parts[0] = f"{parts[0]} with {exp}"
        else:
            parts.append(f"Professional with {exp}")

    if skills:
        skill_text = ", ".join(skills[:8])
        if parts:
            parts.append(f"Core skills include {skill_text}")
        else:
            parts.append(f"Core skills: {skill_text}")

    if not parts and payload["resume_raw_text"]:
        snippet = payload["resume_raw_text"][:240].strip()
        if snippet:
            parts.append(snippet)

    if not parts:
        return None
    return _normalize_summary_text(". ".join(parts) + ".")


def _build_ai_prompt(payload: dict[str, Any]) -> str:
    yoe_line = (
        f"Years of experience: {payload['years_of_experience']}"
        if payload.get("years_of_experience") is not None
        else "Years of experience: (not provided)"
    )
    skills_line = (
        f"Core skills: {', '.join(payload['skills'])}"
        if payload.get("skills")
        else "Core skills: (not provided)"
    )
    title_line = payload.get("current_title") or "(not provided)"
    company_line = payload.get("current_company") or "(not provided)"
    resume_block = payload.get("resume_raw_text") or "(no resume text)"

    return f"""You are an expert recruiter writing a concise candidate overview for an internal shortlist report.

Use ONLY the structured fields and resume excerpt below. Do not invent employers, titles, skills, or experience.

Write exactly 1-2 complete sentences (max 450 characters) suitable for a "Short Summary" table column.
Focus on role, tenure signal, core skills, and one notable theme from the resume when clear.

OUTPUT FORMAT (JSON ONLY):
Return ONLY a valid JSON object (no markdown):
{{
  "short_summary": "<your 1-2 sentence summary>"
}}

{yoe_line}
Current title: {title_line}
Current company: {company_line}
{skills_line}

Resume excerpt:
```
{resume_block}
```
"""


def generate_ai_short_summary(
    candidate: Candidate,
    payload: dict[str, Any] | None = None,
) -> str | None:
    if not configure_gemini_api():
        logger.info(
            "candidate_short_summary_gemini_not_configured candidate_id=%s",
            candidate.pk,
        )
        return None

    payload = payload or build_summary_input_payload(candidate)
    prompt = _build_ai_prompt(payload)
    log_context = {"candidate_id": candidate.pk, "purpose": "short_summary"}

    try:
        result = generate_json_content(prompt, temperature=0.2, log_context=log_context)
        parsed = json.loads(result.text)
    except json.JSONDecodeError as exc:
        logger.warning(
            "candidate_short_summary_json_error candidate_id=%s error=%s",
            candidate.pk,
            exc,
        )
        return None
    except GeminiCallError as exc:
        logger.warning(
            "candidate_short_summary_gemini_error candidate_id=%s error=%s",
            candidate.pk,
            exc,
        )
        return None

    raw = parsed.get("short_summary") or parsed.get("summary")
    return _normalize_summary_text(raw if isinstance(raw, str) else None)


def refresh_candidate_short_summary(candidate: Candidate, *, use_ai: bool = True) -> bool:
    """
    Generate short summary (AI preferred, rules fallback) and persist on the candidate.
    Returns True when a non-empty summary was saved.
    """
    if not candidate.pk:
        return False
    if not has_short_summary_inputs(candidate):
        if candidate.short_summary:
            candidate.short_summary = None
            candidate.save(update_fields=["short_summary", "updated_at"])
        return False

    payload = build_summary_input_payload(candidate)
    summary: str | None = None
    if use_ai:
        summary = generate_ai_short_summary(candidate, payload)
    if not summary:
        summary = build_rules_short_summary(candidate)

    if not summary:
        return False

    candidate.short_summary = summary
    candidate.save(update_fields=["short_summary", "updated_at"])
    logger.info(
        "candidate_short_summary_updated candidate_id=%s len=%s",
        candidate.pk,
        len(summary),
    )
    return True


def dispatch_refresh_candidate_short_summary(
    candidate_id: int,
    *,
    trigger: str = "candidate_update",
) -> None:
    """Regenerate short summary after the current transaction commits (sync for reliability)."""

    def _dispatch() -> None:
        candidate = Candidate.objects.filter(pk=candidate_id, is_active=True).first()
        if not candidate:
            return
        try:
            refresh_candidate_short_summary(candidate)
        except Exception as exc:
            logger.exception(
                "candidate_short_summary_refresh_failed candidate_id=%s trigger=%s error=%s",
                candidate_id,
                trigger,
                exc,
            )

    transaction.on_commit(_dispatch)
