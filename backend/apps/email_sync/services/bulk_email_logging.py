"""
Structured bulk email logging helpers.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Iterator
from contextlib import contextmanager

logger = logging.getLogger("apps.email_sync.bulk_email")


def log_bulk_email_event(
    level: int,
    event: str,
    *,
    batch_id: int | None = None,
    recipient_id: int | None = None,
    candidate_id: int | None = None,
    status: str | None = None,
    error_code: str | None = None,
    graph_request_id: str | None = None,
    duration_ms: int | None = None,
    **extra: object,
) -> None:
    fields: list[str] = [f"event={event}"]
    for key, value in (
        ("batch_id", batch_id),
        ("recipient_id", recipient_id),
        ("candidate_id", candidate_id),
        ("status", status),
        ("error_code", error_code),
        ("graph_request_id", graph_request_id),
        ("duration_ms", duration_ms),
    ):
        if value is not None:
            fields.append(f"{key}={value}")
    for key, value in extra.items():
        if value is not None:
            fields.append(f"{key}={value}")
    logger.log(level, "bulk_email %s", " ".join(fields))


@contextmanager
def bulk_email_timer(
    event: str,
    *,
    batch_id: int | None = None,
    recipient_id: int | None = None,
    candidate_id: int | None = None,
) -> Iterator[None]:
    started = time.perf_counter()
    try:
        yield
    finally:
        duration_ms = int((time.perf_counter() - started) * 1000)
        log_bulk_email_event(
            logging.INFO,
            f"{event}_completed",
            batch_id=batch_id,
            recipient_id=recipient_id,
            candidate_id=candidate_id,
            duration_ms=duration_ms,
        )
