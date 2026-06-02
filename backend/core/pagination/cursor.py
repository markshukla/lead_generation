"""
Cursor pagination helpers for timestamp + id ordering.
"""

from __future__ import annotations

import base64
import json
from datetime import datetime
from typing import Any, Generic, TypeVar

from django.db.models import Q, QuerySet
from django.utils import timezone
from django.utils.dateparse import parse_datetime

T = TypeVar("T")

DEFAULT_LIMIT = 20
MAX_LIMIT = 50


def clamp_limit(raw: str | int | None) -> int:
    try:
        value = int(raw) if raw is not None else DEFAULT_LIMIT
    except (TypeError, ValueError):
        value = DEFAULT_LIMIT
    return max(1, min(value, MAX_LIMIT))


def encode_cursor(*, sent_at: datetime, row_id: int) -> str:
    payload = {"t": sent_at.isoformat(), "id": row_id}
    return base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()


def decode_cursor(cursor: str | None) -> tuple[datetime, int] | None:
    if not cursor:
        return None
    try:
        raw = base64.urlsafe_b64decode(cursor.encode())
        data = json.loads(raw.decode())
        dt = parse_datetime(data.get("t", ""))
        row_id = int(data["id"])
        if dt is None:
            return None
        if timezone.is_naive(dt):
            dt = timezone.make_aware(dt)
        return dt, row_id
    except (ValueError, KeyError, json.JSONDecodeError, TypeError):
        return None


def paginate_queryset(
    qs: QuerySet,
    *,
    cursor: str | None,
    limit: int,
    order_field: str = "sent_at",
    id_field: str = "id",
) -> tuple[list[Any], str | None]:
    """
    Paginate queryset ordered by (-order_field, -id_field).
    Returns (items, next_cursor).
    """
    limit = clamp_limit(limit)
    decoded = decode_cursor(cursor)
    if decoded:
        dt, row_id = decoded
        qs = qs.filter(
            Q(**{f"{order_field}__lt": dt})
            | Q(**{order_field: dt, f"{id_field}__lt": row_id})
        )
    items = list(qs.order_by(f"-{order_field}", f"-{id_field}")[: limit + 1])
    next_cursor = None
    if len(items) > limit:
        items = items[:limit]
        last = items[-1]
        next_cursor = encode_cursor(
            sent_at=getattr(last, order_field),
            row_id=getattr(last, id_field),
        )
    return items, next_cursor
