"""Sync result payload for Outlook/Gmail sync operations."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime


@dataclass
class SyncResult:
    mode: str = "incremental"
    fetched: int = 0
    created: int = 0
    skipped: int = 0
    updated: int = 0
    content_changed: int = 0
    deleted: int = 0
    delta_link_updated: bool = False
    next_page_pending: bool = False
    coverage_complete: bool = False
    rounds_processed: int = 0
    last_synced_at: datetime | None = None
    message: str = ""
    created_ids: list[int] | None = None
    updated_ids: list[int] | None = None
    content_changed_ids: list[int] | None = None

    def to_dict(self) -> dict:
        return {
            "mode": self.mode,
            "fetched": self.fetched,
            "created": self.created,
            "skipped": self.skipped,
            "updated": self.updated,
            "content_changed": self.content_changed,
            "deleted": self.deleted,
            "delta_link_updated": self.delta_link_updated,
            "next_page_pending": self.next_page_pending,
            "coverage_complete": self.coverage_complete,
            "rounds_processed": self.rounds_processed,
            "last_synced_at": self.last_synced_at.isoformat() if self.last_synced_at else None,
            "message": self.message,
            "count": self.created,
            "created_ids": self.created_ids or [],
            "updated_ids": self.updated_ids or [],
            "content_changed_ids": self.content_changed_ids or [],
        }
