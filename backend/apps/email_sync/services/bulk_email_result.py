"""Result payload from bulk email insert/update during sync."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class BulkEmailProcessResult:
    created: int = 0
    updated: int = 0
    skipped: int = 0
    content_changed: int = 0
    created_ids: list[int] = field(default_factory=list)
    updated_ids: list[int] = field(default_factory=list)
    content_changed_ids: list[int] = field(default_factory=list)
