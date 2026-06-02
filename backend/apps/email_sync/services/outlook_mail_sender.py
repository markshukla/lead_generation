"""
Send candidate emails via Microsoft Graph and persist outbound EmailLog rows.
"""

from __future__ import annotations

import logging
from typing import Any

from django.conf import settings
from django.utils import timezone

from apps.authentication.models import User
from apps.candidates.models import Candidate
from apps.email_sync.models import ConversationThread, EmailLog
from apps.email_sync.providers.outlook_client import MicrosoftGraphClient, OutlookGraphAPIError
from apps.email_sync.services.thread_aggregate import ThreadAggregateService
from apps.email_sync.services.thread_resolver import ThreadResolver
from apps.email_sync.utils.email_identity import (
    get_company_mailbox_normalized,
    normalize_email,

)
from core.enums import DirectionChoice, EmailProviderChoice

logger = logging.getLogger(__name__)


def _build_graph_recipients(addresses: list[str]) -> list[dict]:
    out = []
    for raw in addresses:
        norm = normalize_email(raw) or (raw or "").strip()
        if norm:
            out.append({"emailAddress": {"address": norm}})
    return out


def _build_graph_message(
    *,
    subject: str,
    body_html: str,
    body_text: str,
    to_addresses: list[str],
    cc_addresses: list[str] | None = None,
    bcc_addresses: list[str] | None = None,
) -> dict:
    content = body_html or body_text or ""
    content_type = "HTML" if body_html else "Text"
    message: dict[str, Any] = {
        "subject": subject[:255],
        "body": {"contentType": content_type, "content": content},
        "toRecipients": _build_graph_recipients(to_addresses),
    }
    if cc_addresses:
        message["ccRecipients"] = _build_graph_recipients(cc_addresses)
    if bcc_addresses:
        message["bccRecipients"] = _build_graph_recipients(bcc_addresses)
    return message


class OutlookMailSender:
    def __init__(self, *, user: User | None = None, client: MicrosoftGraphClient | None = None):
        self.user = user
        self.client = client or MicrosoftGraphClient()
        self.mailbox = self.client.mailbox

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
    ) -> EmailLog:
        to_list = to_addresses or []
        if not to_list and candidate.primary_email:
            to_list = [candidate.primary_email]
        if not to_list:
            raise ValueError("At least one recipient is required.")

        message = _build_graph_message(
            subject=subject,
            body_html=body_html,
            body_text=body_text,
            to_addresses=to_list,
            cc_addresses=cc_addresses,
            bcc_addresses=bcc_addresses,
        )
        self.client.send_mail(message)

        company_email = get_company_mailbox_normalized() or self.mailbox
        sent_at = timezone.now()
        resolver = ThreadResolver()
        resolver.preload_for_candidates([candidate.pk])
        thread = resolver.resolve_or_create_thread(
            candidate=candidate,
            mailbox=self.mailbox or "",
            provider=EmailProviderChoice.OUTLOOK,
            subject=subject,
            sent_at=sent_at,
            body_preview=(body_text or body_html or "")[:500],
            direction=DirectionChoice.OUTBOUND,
        )
        graph_id = f"sent-{candidate.pk}-{int(sent_at.timestamp())}"
        email_log = EmailLog.objects.create(
            user=self.user,
            candidate=candidate,
            thread=thread,
            mailbox=self.mailbox or "",
            provider=EmailProviderChoice.OUTLOOK,
            message_id=graph_id,
            direction=DirectionChoice.OUTBOUND,
            sender=company_email or self.mailbox,
            recipient=",".join(to_list),
            cc=",".join(cc_addresses or []) or None,
            bcc=",".join(bcc_addresses or []) or None,
            subject=subject[:255],
            body_text=body_text or body_html,
            body_html=body_html or None,
            sent_at=sent_at,
            is_read=True,
        )
        if thread:
            ThreadAggregateService.refresh_threads(thread_ids={thread.pk})
        return email_log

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
        anchor = (
            EmailLog.objects.filter(thread=thread, candidate=candidate)
            .exclude(message_id="")
            .order_by("-sent_at")
            .first()
        )
        if not anchor or not anchor.message_id:
            raise ValueError("No anchor message with Graph id found for this thread.")

        draft_id = self.client.create_reply_draft(anchor.message_id, reply_all=reply_all)
        if not draft_id:
            raise OutlookGraphAPIError("Graph did not return a reply draft id.")
        self.client.update_message_body(draft_id, body_html=body_html, body_text=body_text)
        self.client.send_draft(draft_id)

        company_email = get_company_mailbox_normalized() or self.mailbox
        sent_at = timezone.now()
        email_log = EmailLog.objects.create(
            user=self.user,
            candidate=candidate,
            thread=thread,
            mailbox=self.mailbox or "",
            provider=EmailProviderChoice.OUTLOOK,
            message_id=draft_id,
            direction=DirectionChoice.OUTBOUND,
            sender=company_email or self.mailbox,
            recipient=candidate.primary_email or "",
            cc=",".join(cc_addresses or []) or None,
            subject=(anchor.subject or thread.subject or "")[:255],
            body_text=body_text or body_html,
            body_html=body_html or None,
            in_reply_to=anchor.internet_message_id or "",
            sent_at=sent_at,
            is_read=True,
        )
        ThreadAggregateService.refresh_threads(thread_ids={thread.pk})
        return email_log
