"""Gemini LLM provider for resume and JD parsing."""

from __future__ import annotations

import logging
import sys
from typing import Any

from core.ai.gemini_client import parse_json_lenient


logger = logging.getLogger(__name__)

_LAST_ERROR: str = ""

_RESUME_SCHEMA = {
    "full_name": str,
    "primary_email": str,
    "phone": str,
    "current_title": str,
    "current_designation": str,
    "current_company": str,
    "current_location": str,
    "industry": str,
    "linkedin_url": str,
    "github_url": str,
    "portfolio_url": str,
    "years_of_experience": (int, float),
    "skills": list,
    "education_highlights": list,
    "key_achievements": list,
}

_JD_SCHEMA = {
    "client_job_designation": str,
    "industry_designation": str,
    "job_location": str,
    "mandatory_skills": list,
    "optional_skills": list,
    "key_responsibilities": list,
}

_MAX_STRING_LEN = 255
_MAX_LIST_ITEMS = 25
_MAX_JD_LIST_ITEMS = 20
_MAX_LIST_ITEM_LEN = 255
_MAX_JD_RESPONSIBILITY_LEN = 500


def get_last_error() -> str:
    return _LAST_ERROR


def _set_error(message: str) -> None:
    global _LAST_ERROR
    _LAST_ERROR = message


def gemini_resume(text: str) -> dict[str, Any]:
    prompt = _build_resume_prompt(text)
    raw = _run_gemini(prompt)
    validated = _validate_shape(raw, _RESUME_SCHEMA)
    if not validated and isinstance(raw, dict) and raw and not _LAST_ERROR:
        _set_error("LLM returned JSON but no resume fields matched the expected schema.")
    return validated


def gemini_jd(text: str) -> dict[str, Any]:
    prompt = _build_jd_prompt(text)
    raw = _run_gemini(prompt)
    validated = _validate_jd_shape(raw)
    if not validated and isinstance(raw, dict) and raw and not _LAST_ERROR:
        _set_error("LLM returned JSON but no JD fields matched the expected schema.")
    return validated


def _run_gemini(prompt: str) -> dict[str, Any]:
    global _LAST_ERROR
    _LAST_ERROR = ""

    try:
        import google.generativeai  # noqa: F401, WPS433
    except ImportError:
        _set_error(
            "google-generativeai is not installed for this interpreter: "
            f"{sys.executable}. pip install google-generativeai (or pip install -r "
            "requirements/dev.txt), restart the API, or set RESUME_LLM_PROVIDER=none."
        )
        logger.warning(_LAST_ERROR)
        return {}

    from core.ai.gemini_client import GeminiCallError, generate_json_content, parse_json_lenient

    try:
        result = generate_json_content(prompt, temperature=0.1)
    except GeminiCallError as exc:
        _set_error(str(exc))
        logger.warning("Gemini call failed: %s", exc)
        if exc.last_exception is not None:
            raise exc.last_exception from exc
        return {}

    return parse_json_lenient(result.text)


_RESUME_PROMPT = """You are a resume parsing assistant. Extract structured
candidate details from the resume text below and return ONLY a JSON object
(no prose, no markdown fences). Use these exact keys, and omit any key whose
value you cannot determine with reasonable confidence:

- full_name, primary_email, phone, current_title, current_designation,
  current_company, current_location, industry, linkedin_url, github_url,
  portfolio_url, years_of_experience, skills, education_highlights, key_achievements

Rules:
- Return a SINGLE valid JSON object.
- Do NOT invent data. If unsure, omit the key.

Resume text:
\"\"\"
{text}
\"\"\"
"""

_JD_PROMPT = """You are a job description parsing assistant. Extract structured
job posting fields from the text below and return ONLY a JSON object
(no prose, no markdown fences). Use these exact keys, and omit any key whose
value you cannot determine with reasonable confidence:

- client_job_designation: job title (string)
- industry_designation: simplified title (string)
- job_location: location (string)
- mandatory_skills: required skills/qualifications (array of strings, max 20)
- optional_skills: nice-to-have/preferred skills (array of strings, max 20)
- key_responsibilities: responsibility bullets (array of strings, max 12)

Rules:
- Return a SINGLE valid JSON object.
- Do NOT invent data. If unsure, omit the key.
- Split required vs preferred skills when the document distinguishes them.

Job description text:
\"\"\"
{text}
\"\"\"
"""


def _build_resume_prompt(text: str) -> str:
    return _RESUME_PROMPT.format(text=text)


def _build_jd_prompt(text: str) -> str:
    return _JD_PROMPT.format(text=text)


def _loads_lenient(payload: str) -> dict[str, Any]:
    return parse_json_lenient(payload)


def _validate_shape(raw: Any, schema: dict) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {}

    out: dict[str, Any] = {}
    for key, expected in schema.items():
        if key not in raw:
            continue
        value = raw[key]
        if value in (None, "", []):
            continue

        if expected is list:
            if not isinstance(value, list):
                continue
            cleaned = []
            max_items = _MAX_LIST_ITEMS
            max_len = _MAX_LIST_ITEM_LEN
            for item in value:
                if isinstance(item, str):
                    trimmed = item.strip()
                    if trimmed:
                        cleaned.append(trimmed[:max_len])
                if len(cleaned) >= max_items:
                    break
            if cleaned:
                out[key] = cleaned
            continue

        if expected is str:
            if not isinstance(value, str):
                continue
            trimmed = " ".join(value.split())[:_MAX_STRING_LEN]
            if trimmed:
                out[key] = trimmed
            continue

        if isinstance(value, bool):
            continue
        if isinstance(value, (int, float)):
            out[key] = float(value)
            continue
        if isinstance(value, str):
            try:
                out[key] = float(value.strip())
            except ValueError:
                continue

    return out


def _validate_jd_shape(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {}

    out: dict[str, Any] = {}
    for key, expected in _JD_SCHEMA.items():
        if key not in raw:
            continue
        value = raw[key]
        if value in (None, "", []):
            continue

        if expected is list:
            if not isinstance(value, list):
                continue
            max_len = _MAX_JD_RESPONSIBILITY_LEN if key == "key_responsibilities" else _MAX_LIST_ITEM_LEN
            max_items = 12 if key == "key_responsibilities" else _MAX_JD_LIST_ITEMS
            cleaned = []
            for item in value:
                if isinstance(item, str):
                    trimmed = item.strip()
                    if trimmed:
                        cleaned.append(trimmed[:max_len])
                if len(cleaned) >= max_items:
                    break
            if cleaned:
                out[key] = cleaned
            continue

        if expected is str and isinstance(value, str):
            trimmed = " ".join(value.split())[:_MAX_STRING_LEN]
            if trimmed:
                out[key] = trimmed

    return out
