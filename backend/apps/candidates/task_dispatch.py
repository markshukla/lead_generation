"""Shared, bounded Celery publication for candidate post-commit work."""

from __future__ import annotations

import logging
from collections.abc import Mapping, Sequence
from typing import Any

from django.conf import settings
from django.db import transaction
from kombu import Producer


def _publish_task(task, *, args: Sequence[Any], kwargs: Mapping[str, Any]) -> None:
    """Publish once using a short, explicit broker connection attempt."""
    options = {
        "args": tuple(args),
        "kwargs": dict(kwargs),
        "ignore_result": True,
        "retry": False,
    }
    if task.app.conf.task_always_eager:
        task.apply_async(**options)
        return

    timeout = float(
        getattr(settings, "CANDIDATE_TASK_PUBLISH_TIMEOUT_SECONDS", 0.5)
        or 0.5
    )
    transport_options = {
        "socket_connect_timeout": timeout,
        "socket_timeout": timeout,
        "retry_on_timeout": False,
    }
    with task.app.connection_for_write(
        connect_timeout=timeout,
        transport_options=transport_options,
    ) as connection:
        connection.ensure_connection(max_retries=0)
        producer = Producer(connection)
        try:
            task.apply_async(producer=producer, **options)
        finally:
            producer.release()


def dispatch_task_after_commit(
    task,
    *,
    args: Sequence[Any] = (),
    kwargs: Mapping[str, Any] | None = None,
    logger: logging.Logger,
    failure_event: str,
    context: Mapping[str, Any],
) -> None:
    """
    Publish fire-and-forget work only after a successful commit.

    Publication is deliberately fail-fast. The caller's database transaction has
    already committed, so a broker outage is reported without holding the HTTP
    response through Celery's retry loop.
    """

    def _dispatch() -> None:
        try:
            _publish_task(task, args=args, kwargs=kwargs or {})
        except Exception as exc:
            details = " ".join(f"{key}={value}" for key, value in context.items())
            logger.warning(
                "%s %s error=%s",
                failure_event,
                details,
                exc,
            )

    transaction.on_commit(_dispatch)
