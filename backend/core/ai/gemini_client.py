"""
Central Gemini model configuration, retry policy, and JSON generation helper.

All Gemini callers should read model names and retry settings from Django
settings via this module — do not hardcode model names in business logic.
"""

from __future__ import annotations

import json
import logging
import re
import time
from dataclasses import dataclass, field
from typing import Any

from django.conf import settings

logger = logging.getLogger(__name__)


class GeminiCallError(Exception):
    """Raised when all configured Gemini models fail."""

    def __init__(
        self,
        message: str,
        *,
        last_exception: Exception | None = None,
        models_tried: list[str] | None = None,
    ) -> None:
        super().__init__(message)
        self.last_exception = last_exception
        self.models_tried = models_tried or []


def get_configured_gemini_models() -> list[str]:
    primary = (getattr(settings, "RESUME_LLM_MODEL", "") or "").strip()
    fallback = (getattr(settings, "RESUME_LLM_FALLBACK_MODEL", "") or "").strip()
    return [m for m in dict.fromkeys([primary, fallback]) if m]


def get_gemini_timeout_seconds() -> int:
    return int(getattr(settings, "RESUME_LLM_TIMEOUT_SECONDS", 12) or 12)


def get_gemini_max_retries() -> int:
    return max(1, int(getattr(settings, "RESUME_LLM_MAX_RETRIES", 3) or 3))


def get_gemini_retry_initial_seconds() -> float:
    return float(getattr(settings, "RESUME_LLM_RETRY_INITIAL_SECONDS", 0.5) or 0.5)


def get_gemini_retry_max_seconds() -> float:
    return float(getattr(settings, "RESUME_LLM_RETRY_MAX_SECONDS", 2.0) or 2.0)


def _exception_status_code(exc: BaseException) -> int | None:
    for attr in ("status_code", "status", "code"):
        value = getattr(exc, attr, None)
        if isinstance(value, int):
            return value
        if isinstance(value, str) and value.isdigit():
            return int(value)
    return None


def is_model_not_found_error(exc: BaseException) -> bool:
    status_code = _exception_status_code(exc)
    if status_code == 404:
        return True
    msg = str(exc).lower()
    return "404" in msg and ("model" in msg or "not found" in msg)


def is_non_retryable_gemini_error(exc: BaseException) -> bool:
    if is_model_not_found_error(exc):
        return True
    msg = str(exc).lower()
    if "api key" in msg or "api_key" in msg or "permission" in msg or "401" in msg:
        return True
    if "403" in msg or "invalid" in msg and "key" in msg:
        return True
    status_code = _exception_status_code(exc)
    if status_code in {401, 403, 404}:
        return True
    return False


def is_retryable_gemini_error(exc: BaseException) -> bool:
    if is_non_retryable_gemini_error(exc):
        return False
    type_name = type(exc).__name__.lower()
    msg = str(exc).lower()
    if "429" in msg or "rate" in msg or "quota" in msg or "resourceexhausted" in type_name:
        return True
    if "timeout" in msg or "timed out" in msg or "deadline" in msg:
        return True
    if "503" in msg or "500" in msg or "unavailable" in msg or "internal" in msg:
        return True
    status_code = _exception_status_code(exc)
    if status_code in {429, 500, 503, 504}:
        return True
    try:
        from google.api_core import exceptions as gexc  # type: ignore  # noqa: WPS433

        if isinstance(
            exc,
            (
                gexc.ServiceUnavailable,
                gexc.DeadlineExceeded,
                gexc.ResourceExhausted,
                gexc.InternalServerError,
                gexc.GatewayTimeout,
            ),
        ):
            return True
    except ImportError:
        pass
    return False


def configure_gemini_api() -> bool:
    api_key = (getattr(settings, "GEMINI_API_KEY", "") or "").strip()
    if not api_key:
        return False
    import google.generativeai as genai  # type: ignore  # noqa: WPS433

    genai.configure(api_key=api_key)
    return True


def _strip_json_fences(payload: str) -> str:
    candidate = payload.strip()
    if candidate.startswith("```"):
        candidate = re.sub(r"^```[a-zA-Z]*\n?", "", candidate)
        candidate = re.sub(r"\n?```$", "", candidate)
    return candidate.strip()


def _call_model_once(
    genai: Any,
    model_name: str,
    prompt: str,
    *,
    temperature: float,
    per_call_timeout: int,
) -> str:
    from google.api_core import retry as api_retry  # type: ignore  # noqa: WPS433

    model = genai.GenerativeModel(
        model_name,
        generation_config={
            "response_mime_type": "application/json",
            "temperature": temperature,
        },
    )
    response = model.generate_content(
        prompt,
        request_options={
            "timeout": per_call_timeout,
            "retry": api_retry.Retry(
                initial=get_gemini_retry_initial_seconds(),
                maximum=get_gemini_retry_max_seconds(),
                multiplier=2.0,
                deadline=float(per_call_timeout),
            ),
        },
    )
    cand_list = getattr(response, "candidates", None)
    if cand_list is not None and not cand_list:
        feedback = getattr(response, "prompt_feedback", None)
        block_reason = getattr(feedback, "block_reason", None) if feedback else None
        raise RuntimeError(f"Gemini returned no candidates (block_reason={block_reason!r})")

    try:
        payload = (response.text or "").strip()
    except ValueError as exc:
        raise RuntimeError(f"Gemini response had no readable text ({exc}).") from exc

    if not payload:
        raise RuntimeError("Gemini returned an empty generation payload.")
    return payload


@dataclass
class GeminiJsonResult:
    text: str
    model_name: str
    models_tried: list[str] = field(default_factory=list)


def generate_json_content(
    prompt: str,
    *,
    temperature: float = 0.1,
    log_context: dict[str, Any] | None = None,
) -> GeminiJsonResult:
    """
    Call Gemini with primary/fallback models and bounded retries.

    Raises ``GeminiCallError`` when all models are exhausted.
    """
    if not configure_gemini_api():
        raise GeminiCallError("GEMINI_API_KEY is not configured.")

    import google.generativeai as genai  # type: ignore  # noqa: WPS433

    models = get_configured_gemini_models()
    if not models:
        raise GeminiCallError("RESUME_LLM_MODEL and RESUME_LLM_FALLBACK_MODEL are both empty.")

    timeout = get_gemini_timeout_seconds()
    max_retries = get_gemini_max_retries()
    per_model_timeout = max(4, timeout // max(1, len(models)))
    ctx = log_context or {}

    last_exc: Exception | None = None
    tried: list[str] = []

    for model_name in models:
        tried.append(model_name)
        for attempt in range(1, max_retries + 1):
            try:
                logger.info(
                    "gemini_request model=%s attempt=%s/%s %s",
                    model_name,
                    attempt,
                    max_retries,
                    " ".join(f"{k}={v}" for k, v in ctx.items()),
                )
                text = _call_model_once(
                    genai,
                    model_name,
                    prompt,
                    temperature=temperature,
                    per_call_timeout=per_model_timeout,
                )
                if len(tried) > 1 or attempt > 1:
                    logger.info(
                        "gemini_success model=%s attempt=%s models_tried=%s",
                        model_name,
                        attempt,
                        tried,
                    )
                return GeminiJsonResult(text=_strip_json_fences(text), model_name=model_name, models_tried=tried)
            except Exception as exc:
                last_exc = exc
                category = "retryable" if is_retryable_gemini_error(exc) else "non_retryable"
                logger.warning(
                    "gemini_model_failed model=%s attempt=%s/%s category=%s error=%s",
                    model_name,
                    attempt,
                    max_retries,
                    category,
                    exc,
                )
                if is_non_retryable_gemini_error(exc):
                    break
                if not is_retryable_gemini_error(exc) or attempt >= max_retries:
                    break
                delay = min(
                    get_gemini_retry_max_seconds(),
                    get_gemini_retry_initial_seconds() * (2 ** (attempt - 1)),
                )
                time.sleep(delay)

    raise GeminiCallError(
        f"All Gemini models failed ({', '.join(tried)}): {last_exc}",
        last_exception=last_exc,
        models_tried=tried,
    )


def parse_json_lenient(payload: str) -> dict[str, Any]:
    candidate = _strip_json_fences(payload)
    try:
        parsed = json.loads(candidate)
        return parsed if isinstance(parsed, dict) else {}
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", candidate, flags=re.DOTALL)
        if match:
            try:
                parsed = json.loads(match.group(0))
                return parsed if isinstance(parsed, dict) else {}
            except json.JSONDecodeError:
                return {}
        return {}
