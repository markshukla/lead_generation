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
    deleted: int = 0
    delta_link_updated: bool = False
    next_page_pending: bool = False
    last_synced_at: datetime | None = None
    message: str = ""

    def to_dict(self) -> dict:
        return {
            "mode": self.mode,
            "fetched": self.fetched,
            "created": self.created,
            "skipped": self.skipped,
            "updated": self.updated,
            "deleted": self.deleted,
            "delta_link_updated": self.delta_link_updated,
            "next_page_pending": self.next_page_pending,
            "last_synced_at": self.last_synced_at.isoformat() if self.last_synced_at else None,
            "message": self.message,
            "count": self.created,
        }
