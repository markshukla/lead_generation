"""
V2 stub — per-coordinator delegated OAuth send (not implemented in V1).
"""

from __future__ import annotations

from apps.authentication.models import User
from apps.candidates.models import Candidate
from apps.email_sync.models import EmailLog
from apps.email_sync.services.email_sender import OutboundAttachment


class CoordinatorMailboxSender:
    """Placeholder for V2 per-coordinator mailbox send."""

    def __init__(self, *, user: User, coordinator: User):
        self.user = user
        self.coordinator = coordinator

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
        raise NotImplementedError(
            "CoordinatorMailboxSender is not implemented. V1 uses SharedMailboxSender only."
        )
