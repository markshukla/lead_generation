"""
Base provider interfaces for email sync.

Minimal abstractions so Outlook/Gmail can share orchestration patterns
without over-engineering the current implementation.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Iterator


class BaseMailProvider(ABC):
    """Graph/Gmail HTTP provider — fetch raw message payloads."""

    @abstractmethod
    def fetch_message_stream(self, folder: str | None = None, max_pages: int | None = None) -> Iterator[Any]:
        raise NotImplementedError

    @abstractmethod
    def fetch_attachment_bytes(self, message_id: str) -> list[dict]:
        raise NotImplementedError
