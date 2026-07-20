"""
V1 outbound sender — wraps OutlookMailSender for the shared OUTLOOK_MAILBOX.
"""

from __future__ import annotations

from apps.authentication.models import User
from apps.candidates.models import Candidate
from apps.email_sync.models import ConversationThread, EmailLog
from apps.email_sync.services.email_sender import OutboundAttachment
from apps.email_sync.services.outlook_mail_sender import OutlookMailSender


class SharedMailboxSender:
    def __init__(self, *, user: User | None = None):
        self._user = user
        self._mailer_instance: OutlookMailSender | None = None

    @property
    def _mailer(self) -> OutlookMailSender:
        if self._mailer_instance is None:
            self._mailer_instance = OutlookMailSender(user=self._user)
        return self._mailer_instance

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
        return self._mailer.send_new_to_candidate(
            candidate=candidate,
            subject=subject,
            body_html=body_html,
            body_text=body_text,
            to_addresses=to_addresses,
            cc_addresses=cc_addresses,
            bcc_addresses=bcc_addresses,
            attachments=attachments,
            existing_email_log=existing_email_log,
        )

    def reply_to_thread(
        self,
        *,
        thread: ConversationThread,
        candidate: Candidate,
        body_html: str = "",
        body_text: str = "",
        reply_all: bool = False,
        cc_addresses: list[str] | None = None,
    ) -> EmailLog:
        return self._mailer.reply_to_thread(
            thread=thread,
            candidate=candidate,
            body_html=body_html,
            body_text=body_text,
            reply_all=reply_all,
            cc_addresses=cc_addresses,
        )
