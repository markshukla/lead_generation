"""
Request logging middleware and structured JSON formatter.

Provides:
- ``RequestLoggingMiddleware`` — async-safe middleware that assigns a unique
  request ID, stores per-request context in ``contextvars``, and logs
  request / response lifecycle events with timing.
- ``AppJsonFormatter`` — JSON log formatter that injects request context and
  environment info into every log record.
- ``RequestIdFilter`` — logging filter for the colored console formatter.
- ``get_current_request_id()`` — retrieve the active request ID from any
  call-site (sync or async).
"""

from __future__ import annotations

import logging
import os
import time
import uuid
from contextvars import ContextVar, Token
from typing import Any, Callable

from asgiref.sync import iscoroutinefunction, markcoroutinefunction
from django.conf import settings
from django.http import HttpRequest, HttpResponse
from pythonjsonlogger.json import JsonFormatter

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Context variables (async-safe replacement for threading.local)
# ---------------------------------------------------------------------------
_request_id_var: ContextVar[str] = ContextVar("request_id", default="-")
_user_id_var: ContextVar[str] = ContextVar("user_id", default="-")
_session_id_var: ContextVar[str] = ContextVar("session_id", default="-")
_request_path_var: ContextVar[str] = ContextVar("request_path", default="-")
_method_var: ContextVar[str] = ContextVar("method", default="-")

_DEFAULT_SKIP_PATHS = ("/health/", "/readiness/", "/favicon.ico")
_skip_log_paths: frozenset[str] | None = None


def _get_skip_paths() -> frozenset[str]:
    """Lazy-init so we never touch ``settings`` at import time."""
    global _skip_log_paths  # noqa: PLW0603
    if _skip_log_paths is None:
        _skip_log_paths = frozenset(getattr(settings, "REQUEST_LOG_SKIP_PATHS", _DEFAULT_SKIP_PATHS))
    return _skip_log_paths


def get_current_request_id() -> str:
    """Return the current request ID (works in both sync and async contexts)."""
    return _request_id_var.get()


# ---------------------------------------------------------------------------
# JSON Formatter
# ---------------------------------------------------------------------------
class AppJsonFormatter(JsonFormatter):
    """JSON formatter that injects per-request context and environment info."""

    def add_fields(
        self,
        log_record: dict[str, Any],
        record: logging.LogRecord,
        message_dict: dict[str, Any],
    ) -> None:
        super().add_fields(log_record, record, message_dict)

        log_record.setdefault("timestamp", self.formatTime(record, self.datefmt))
        log_record.pop("asctime", None)

        log_record.setdefault("level", record.levelname)
        log_record.pop("levelname", None)

        log_record.setdefault("logger", record.name)
        log_record.pop("name", None)

        log_record["request_id"] = _request_id_var.get()
        log_record["user_id"] = _user_id_var.get()
        log_record["session_id"] = _session_id_var.get()
        log_record["path"] = _request_path_var.get()
        log_record["method"] = _method_var.get()

        log_record["env"] = getattr(settings, "ENVIRONMENT", "development")

        for attr in ("status_code", "duration_ms"):
            value = getattr(record, attr, None)
            if value is not None:
                log_record[attr] = value


# ---------------------------------------------------------------------------
# Logging Filter (for the colored console handler)
# ---------------------------------------------------------------------------
class RequestIdFilter(logging.Filter):
    """Injects request context into ``LogRecord`` for non-JSON formatters."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = _request_id_var.get()  # type: ignore[attr-defined]
        record.user_id = _user_id_var.get()  # type: ignore[attr-defined]
        record.session_id = _session_id_var.get()  # type: ignore[attr-defined]
        record.request_path = _request_path_var.get()  # type: ignore[attr-defined]
        return True


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------
_ContextTokens = dict[str, Token[str]]


def _resolve_user_id(request: HttpRequest) -> str:
    user = getattr(request, "user", None)
    if user is not None and getattr(user, "is_authenticated", False):
        return str(user.pk)
    return "anonymous"


def _resolve_session_id(request: HttpRequest) -> str:
    session = getattr(request, "session", None)
    if session is not None and getattr(session, "session_key", None):
        return session.session_key
    return "-"


def _elapsed_ms(start: float) -> float:
    return round((time.monotonic() - start) * 1000, 2)


def _log_response(request: HttpRequest, response: HttpResponse, duration_ms: float) -> None:
    status = response.status_code
    if status >= 500:
        log_fn = logger.error
    elif status >= 400:
        log_fn = logger.warning
    else:
        log_fn = logger.info

    log_fn(
        "response %s %s %d %.1fms",
        request.method,
        request.get_full_path(),
        status,
        duration_ms,
        extra={"status_code": status, "duration_ms": duration_ms},
    )


def _set_context(request: HttpRequest) -> _ContextTokens:
    """Populate context vars for the current request; return reset tokens."""
    return {
        "request_id": _request_id_var.set(str(uuid.uuid4())),
        "user_id": _user_id_var.set(_resolve_user_id(request)),
        "session_id": _session_id_var.set(_resolve_session_id(request)),
        "request_path": _request_path_var.set(request.path),
        "method": _method_var.set(request.method),
    }


def _reset_context(tokens: _ContextTokens) -> None:
    """Reset all context vars to prevent bleed between requests."""
    for var, token in (
        (_request_id_var, tokens["request_id"]),
        (_user_id_var, tokens["user_id"]),
        (_session_id_var, tokens["session_id"]),
        (_request_path_var, tokens["request_path"]),
        (_method_var, tokens["method"]),
    ):
        var.reset(token)


# ---------------------------------------------------------------------------
# Middleware
# ---------------------------------------------------------------------------
class RequestLoggingMiddleware:
    """
    Async-safe request logging middleware.

    Assigns a UUID to every request, stores context in ``contextvars``,
    and logs request / response lifecycle events with timing.
    """

    async_capable = True
    sync_capable = True

    def __init__(self, get_response: Callable[..., HttpResponse]) -> None:
        self.get_response = get_response
        if iscoroutinefunction(self.get_response):
            markcoroutinefunction(self)

    # -- sync path ----------------------------------------------------------
    def __call__(self, request: HttpRequest) -> HttpResponse:
        if iscoroutinefunction(self):
            return self.__acall__(request)  # type: ignore[return-value]

        if request.path in _get_skip_paths():
            return self.get_response(request)

        tokens = _set_context(request)
        start = time.monotonic()
        try:
            logger.info("request %s %s", request.method, request.get_full_path())
            response = self.get_response(request)
            _user_id_var.set(_resolve_user_id(request))
            _log_response(request, response, _elapsed_ms(start))
            return response
        finally:
            _reset_context(tokens)

    # -- async path ---------------------------------------------------------
    async def __acall__(self, request: HttpRequest) -> HttpResponse:
        if request.path in _get_skip_paths():
            return await self.get_response(request)

        tokens = _set_context(request)
        start = time.monotonic()
        try:
            logger.info("request %s %s", request.method, request.get_full_path())
            response = await self.get_response(request)
            _user_id_var.set(_resolve_user_id(request))
            _log_response(request, response, _elapsed_ms(start))
            return response
        finally:
            _reset_context(tokens)
