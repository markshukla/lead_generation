"""
AI Resume Parser
================
Provider-agnostic LLM shim used by the resume pipeline as a fallback when
rule-based parsing produces weak results.

Default provider is **Google Gemini** (``gemini-1.5-flash`` — free tier on
Google AI Studio) wired via the ``google-generativeai`` SDK. Credentials come
from Django settings (``GEMINI_API_KEY``) which are populated by
``django-environ`` from ``.env`` in dev and ``.env.prod`` in production.

Design rules:

* :func:`parse_with_llm` never raises. Any failure (missing SDK, missing key,
  timeout, quota exceeded, malformed JSON, invalid shape) returns ``{}`` so the
  caller transparently degrades to the rule-based result.
* Heavy imports (``google.generativeai``) are performed lazily inside the
  provider handler so Django boot is unaffected when the SDK is not installed.
* Adding a new provider means writing another ``_<provider>(text) -> dict``
  handler and registering it in :data:`_PROVIDERS`. No changes to ``pipeline.py``
  or ``resume_service.py`` are required.
"""

from __future__ import annotations

import concurrent.futures
import json
import logging
import sys
import re
from typing import Any, Callable

from django.conf import settings


logger = logging.getLogger(__name__)


_LAST_ERROR: str = ""


_SCHEMA_FIELDS = {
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
_MAX_STRING_LEN = 255
_MAX_LIST_ITEMS = 25
_MAX_LIST_ITEM_LEN = 255


def is_provider_configured() -> bool:
    """
    ``True`` if a non-``none`` provider is selected AND the credential required
    by that provider is present. Used by the pipeline to decide whether a
    missing-result from the LLM warrants a user-facing warning.
    """
    provider = getattr(settings, "RESUME_LLM_PROVIDER", "none").strip().lower()
    if provider in ("", "none", "disabled", "off"):
        return False
    if provider == "gemini":
        return bool((getattr(settings, "GEMINI_API_KEY", "") or "").strip())
    return True


def get_last_error() -> str:
    """Short human-readable reason for the most recent LLM failure, or ``""``."""
    return _LAST_ERROR


def parse_with_llm(text: str) -> dict[str, Any]:
    """
    Ask the configured LLM to extract structured candidate fields from ``text``.

    Returns a dict shaped like the rule parser's output. Keys that the LLM
    could not determine are simply omitted. Returns an empty dict on any
    failure so callers can safely merge without a ``try/except``. The reason
    for a failure (if any) can be read via :func:`get_last_error`.
    """
    global _LAST_ERROR
    _LAST_ERROR = ""

    if not text or not text.strip():
        return {}

    provider = getattr(settings, "RESUME_LLM_PROVIDER", "none").strip().lower()
    if provider in ("", "none", "disabled", "off"):
        return {}

    handler = _PROVIDERS.get(provider)
    if handler is None:
        _LAST_ERROR = f"Unknown RESUME_LLM_PROVIDER: {provider}"
        logger.warning(_LAST_ERROR)
        return {}

    max_chars = int(getattr(settings, "RESUME_LLM_MAX_INPUT_CHARS", 12_000) or 12_000)
    truncated = text[:max_chars]
    timeout = int(getattr(settings, "RESUME_LLM_TIMEOUT_SECONDS", 12) or 12)

    # Enforce a *hard* deadline covering the whole call (including the SDK's
    # internal retry loop). Without this the Google SDK's gRPC retry policy
    # can drag a single call far beyond our configured timeout on 503/504.
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(handler, truncated)
            try:
                raw = future.result(timeout=timeout)
            except concurrent.futures.TimeoutError as exc:
                future.cancel()
                _LAST_ERROR = f"LLM call exceeded {timeout}s hard deadline"
                logger.warning(_LAST_ERROR)
                raise exc
    except concurrent.futures.TimeoutError:
        return {}
    except Exception as exc:  # noqa: BLE001 — never leak LLM failures to callers
        _LAST_ERROR = f"{type(exc).__name__}: {exc}".splitlines()[0][:240]
        logger.exception("Resume LLM provider %s failed", provider)
        return {}

    validated = _validate_shape(raw)
    if (
        not validated
        and isinstance(raw, dict)
        and raw
        and not _LAST_ERROR
    ):
        _LAST_ERROR = "LLM returned JSON but no fields matched the expected schema."
    return validated


# ----------------------------------------------------------------------------
# Providers
# ----------------------------------------------------------------------------

def _gemini(text: str) -> dict[str, Any]:
    global _LAST_ERROR

    api_key = (getattr(settings, "GEMINI_API_KEY", "") or "").strip()
    if not api_key:
        logger.debug("GEMINI_API_KEY not set — skipping Gemini fallback.")
        return {}

    try:
        import google.generativeai as genai  # type: ignore  # noqa: WPS433
    except ImportError:
        _LAST_ERROR = (
            "google-generativeai is not installed for this interpreter: "
            f"{sys.executable}. pip install google-generativeai (or pip install -r "
            "requirements/dev.txt), restart the API, or set RESUME_LLM_PROVIDER=none. "
            "Tip: backend/scripts/run_local_api.sh forces backend/.venv."
        )
        logger.warning(_LAST_ERROR)
        return {}

    genai.configure(api_key=api_key)

    # Cap the SDK's own retry loop to our timeout budget. Without a ``retry``
    # the default api_core policy retries 503s with exponential backoff and
    # can easily exceed the per-request ``timeout``. We use ``deadline`` so
    # ALL retries together are bounded.
    from google.api_core import exceptions as _gexc  # type: ignore  # noqa: WPS433

    timeout = int(getattr(settings, "RESUME_LLM_TIMEOUT_SECONDS", 12) or 12)
    primary = (getattr(settings, "RESUME_LLM_MODEL", "gemini-2.5-flash-lite") or "").strip()
    fallback = (getattr(settings, "RESUME_LLM_FALLBACK_MODEL", "") or "").strip()
    # Dedup while preserving order; drop blanks. At least one model is required.
    candidates = [m for m in dict.fromkeys([primary, fallback]) if m]
    if not candidates:
        _LAST_ERROR = (
            "RESUME_LLM_MODEL and RESUME_LLM_FALLBACK_MODEL are both empty; "
            "set at least one Gemini model id."
        )
        logger.warning(_LAST_ERROR)
        return {}

    # Split the total timeout across models so a stuck primary cannot starve
    # the fallback. Clamp to a sensible minimum so neither slice is too small
    # to be useful.
    per_model = max(4, timeout // max(1, len(candidates)))

    prompt = _build_prompt(text)

    # Recoverable errors = Google is having a bad moment. Try the next model.
    # Anything else (auth, invalid argument, permission, not found) is raised
    # so the outer ``parse_with_llm`` handler can capture and surface it.
    recoverable = (
        _gexc.ServiceUnavailable,
        _gexc.DeadlineExceeded,
        _gexc.ResourceExhausted,
        _gexc.InternalServerError,
        _gexc.GatewayTimeout,
    )

    last_exc: Exception | None = None
    tried: list[str] = []
    for model_name in candidates:
        tried.append(model_name)
        try:
            result = _call_gemini_once(genai, model_name, prompt, per_model)
        except RuntimeError as exc:
            logger.warning(
                "Gemini model %s yielded no usable output (%s); trying next candidate",
                model_name,
                exc,
            )
            last_exc = exc
            continue
        except recoverable as exc:
            logger.warning(
                "Gemini model %s unavailable (%s); trying next candidate",
                model_name,
                type(exc).__name__,
            )
            last_exc = exc
            continue
        if result:
            if len(tried) > 1:
                logger.info("Gemini fallback succeeded on model %s", model_name)
            return result
        # Model returned an empty payload — treat like a soft failure and try
        # the next candidate rather than giving up entirely.
        last_exc = last_exc or RuntimeError(
            f"model {model_name} returned empty payload"
        )

    if last_exc is not None:
        # Re-raise with context so ``_LAST_ERROR`` records which models we
        # tried. The outer handler only reads the last line of the message.
        raise type(last_exc)(
            f"all Gemini models failed ({', '.join(tried)}): {last_exc}"
        ) from last_exc
    return {}


def _call_gemini_once(
    genai: Any,
    model_name: str,
    prompt: str,
    per_call_timeout: int,
) -> dict[str, Any]:
    """
    Single-model Gemini invocation. Raises on any provider error so
    :func:`_gemini` can decide whether to fall through to another model.
    """
    from google.api_core import retry as _api_retry  # type: ignore  # noqa: WPS433

    model = genai.GenerativeModel(
        model_name,
        generation_config={
            "response_mime_type": "application/json",
            "temperature": 0.1,
        },
    )
    response = model.generate_content(
        prompt,
        request_options={
            "timeout": per_call_timeout,
            "retry": _api_retry.Retry(
                initial=0.5,
                maximum=2.0,
                multiplier=2.0,
                deadline=float(per_call_timeout),
            ),
        },
    )
    cand_list = getattr(response, "candidates", None)
    if cand_list is not None and not cand_list:
        feedback = getattr(response, "prompt_feedback", None)
        block_reason = getattr(feedback, "block_reason", None) if feedback else None
        raise RuntimeError(
            f"Gemini returned no candidates (block_reason={block_reason!r})"
        )

    try:
        payload = (response.text or "").strip()
    except ValueError as exc:
        raise RuntimeError(f"Gemini response had no readable text ({exc}).") from exc

    if not payload:
        raise RuntimeError("Gemini returned an empty generation payload.")
    return _loads_lenient(payload)


_PROVIDERS: dict[str, Callable[[str], dict[str, Any]]] = {
    "gemini": _gemini,
    # Register additional providers here as needed (openai, anthropic, ollama, ...).
}


# ----------------------------------------------------------------------------
# Prompt + JSON helpers
# ----------------------------------------------------------------------------

_PROMPT_TEMPLATE = """You are a resume parsing assistant. Extract structured
candidate details from the resume text below and return ONLY a JSON object
(no prose, no markdown fences). Use these exact keys, and omit any key whose
value you cannot determine with reasonable confidence:

- full_name: the candidate's full name (string, 2-4 tokens).
- full_name: the candidate's full name (string, usually 2-6 tokens; preserve clear honorifics/ranks like Dr, Col, Colonel when they appear as part of the name line).
- primary_email: the best contact email (string).
- phone: primary phone number in international format if possible (string).
- current_title: current or most recent job title (string).
- current_designation: formal designation if it differs from current_title (string).
- current_company: current or most recent employer (string).
- current_location: city / state / country (string).
- industry: concise industry / domain summary (string).
- linkedin_url: full LinkedIn profile URL (string).
- github_url: full GitHub profile URL (string).
- portfolio_url: personal website or portfolio URL (string).
- years_of_experience: total years of professional experience (number).
- skills: list of technical skills (array of strings, max 25).
- education_highlights: concise education summary bullets (array of strings, max 25).
- key_achievements: concise achievements / awards / impact bullets (array of strings, max 25).

Rules:
- Return a SINGLE valid JSON object.
- Do NOT invent data. If unsure, omit the key.
- Keep strings concise; no trailing commentary.

Resume text:
\"\"\"
{text}
\"\"\"
"""


def _build_prompt(text: str) -> str:
    return _PROMPT_TEMPLATE.format(text=text)


def _loads_lenient(payload: str) -> dict[str, Any]:
    """Parse a JSON object from ``payload``, tolerating code fences / prose."""
    candidate = payload.strip()
    if candidate.startswith("```"):
        candidate = re.sub(r"^```[a-zA-Z]*\n?", "", candidate)
        candidate = re.sub(r"\n?```$", "", candidate)
    try:
        return json.loads(candidate)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", candidate, flags=re.DOTALL)
        if match:
            try:
                return json.loads(match.group(0))
            except json.JSONDecodeError:
                return {}
        return {}


def _validate_shape(raw: Any) -> dict[str, Any]:
    """Keep only known keys with correct types; coerce/clamp where sensible."""
    if not isinstance(raw, dict):
        return {}

    out: dict[str, Any] = {}
    for key, expected in _SCHEMA_FIELDS.items():
        if key not in raw:
            continue
        value = raw[key]
        if value in (None, "", []):
            continue

        if expected is list:
            if not isinstance(value, list):
                continue
            cleaned = []
            for item in value:
                if isinstance(item, str):
                    trimmed = item.strip()
                    if trimmed:
                        cleaned.append(trimmed[:_MAX_LIST_ITEM_LEN])
                if len(cleaned) >= _MAX_LIST_ITEMS:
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

        # numeric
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
