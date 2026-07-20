"""
Email sender abstraction for outbound mail.

V1: SharedMailboxSender (application permissions / OUTLOOK_MAILBOX).
V2: CoordinatorMailboxSender (delegated OAuth — not implemented).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from apps.authentication.models import User
from apps.candidates.models import Candidate
from apps.email_sync.models import EmailLog


@dataclass(frozen=True)
class OutboundAttachment:
    name: str
    content_bytes: bytes
    content_type: str = "application/octet-stream"


class EmailSender(Protocol):
    def send_new_to_candidate(
        self,
        *,
        candidate: Candidate,
        subject: str,
        body_html: str = "",
        body_text: str = "",
        to_addresses: list[str] | None = None,
        cc_addresses: list[str] | None = None,
        bcc_addresses: list[str] | None = None,
        attachments: list[OutboundAttachment] | None = None,
        existing_email_log: EmailLog | None = None,
    ) -> EmailLog:
        ...
