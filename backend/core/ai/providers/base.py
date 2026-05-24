"""LLM dispatch for resume and JD parsing fallbacks."""

from __future__ import annotations

import concurrent.futures
import logging
from typing import Any

from django.conf import settings

from core.ai.providers import gemini


logger = logging.getLogger(__name__)

_PROVIDERS = {
    "gemini": {
        "resume": gemini.gemini_resume,
        "jd": gemini.gemini_jd,
    },
}


def is_provider_configured() -> bool:
    provider = getattr(settings, "RESUME_LLM_PROVIDER", "none").strip().lower()
    if provider in ("", "none", "disabled", "off"):
        return False
    if provider == "gemini":
        return bool((getattr(settings, "GEMINI_API_KEY", "") or "").strip())
    return True


def get_last_error() -> str:
    return gemini.get_last_error()


def parse_resume_with_llm(text: str) -> dict[str, Any]:
    return _parse_with_llm(text, task="resume")


def parse_jd_with_llm(text: str) -> dict[str, Any]:
    return _parse_with_llm(text, task="jd")


def _parse_with_llm(text: str, *, task: str) -> dict[str, Any]:
    gemini._set_error("")

    if not text or not text.strip():
        return {}

    provider = getattr(settings, "RESUME_LLM_PROVIDER", "none").strip().lower()
    if provider in ("", "none", "disabled", "off"):
        return {}

    handlers = _PROVIDERS.get(provider)
    if handlers is None:
        gemini._set_error(f"Unknown RESUME_LLM_PROVIDER: {provider}")
        logger.warning(gemini.get_last_error())
        return {}

    handler = handlers.get(task)
    if handler is None:
        gemini._set_error(f"No LLM handler for task {task!r}")
        return {}

    max_chars = int(getattr(settings, "RESUME_LLM_MAX_INPUT_CHARS", 12_000) or 12_000)
    truncated = text[:max_chars]
    timeout = int(getattr(settings, "RESUME_LLM_TIMEOUT_SECONDS", 12) or 12)

    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(handler, truncated)
            try:
                return future.result(timeout=timeout)
            except concurrent.futures.TimeoutError as exc:
                future.cancel()
                gemini._set_error(f"LLM call exceeded {timeout}s hard deadline")
                logger.warning(gemini.get_last_error())
                raise exc
    except concurrent.futures.TimeoutError:
        return {}
    except Exception as exc:  # noqa: BLE001
        gemini._set_error(f"{type(exc).__name__}: {exc}".splitlines()[0][:240])
        logger.exception("LLM provider %s failed for task %s", provider, task)
        return {}
