"""
Send candidate emails via Microsoft Graph and persist outbound EmailLog rows.
"""

from __future__ import annotations

import base64
import logging
import uuid
from typing import Any

from django.conf import settings
from django.utils import timezone

from apps.authentication.models import User
from apps.candidates.models import Candidate
from apps.email_sync.models import ConversationThread, EmailLog
from apps.email_sync.providers.outlook_client import MicrosoftGraphClient, OutlookGraphAPIError
from apps.email_sync.services.bulk_email_logging import log_bulk_email_event
from apps.email_sync.services.bulk_email_security_service import (
    sanitize_email_subject,
    sanitize_recipient_address,
)
from apps.email_sync.services.email_sender import OutboundAttachment
from apps.email_sync.services.thread_aggregate import ThreadAggregateService
from apps.email_sync.services.thread_resolver import ThreadResolver
from apps.email_sync.utils.email_identity import (
    get_company_mailbox_normalized,
    normalize_email,

)
from core.enums import DirectionChoice, EmailProviderChoice

logger = logging.getLogger(__name__)


def _attachment_metadata(attachments: list[OutboundAttachment] | None) -> list[dict[str, Any]]:
    return [
        {"name": item.name, "size": len(item.content_bytes), "contentType": item.content_type}
        for item in (attachments or [])
    ]


def build_bulk_email_log_message_id(*, batch_id: int, recipient_id: int, attempt: int) -> str:
    return f"bulk-email-{batch_id}-{recipient_id}-attempt-{attempt}-{uuid.uuid4().hex[:12]}"


def _build_graph_recipients(addresses: list[str]) -> list[dict]:
    out = []
    for raw in addresses:
        try:
            safe = sanitize_recipient_address(raw or "")
        except ValueError:
            continue
        norm = normalize_email(safe) or safe
        if norm:
            out.append({"emailAddress": {"address": norm}})
    return out


def _build_graph_attachments(attachments: list[OutboundAttachment] | None) -> list[dict]:
    out: list[dict] = []
    for item in attachments or []:
        if not item.content_bytes:
            continue
        out.append(
            {
                "@odata.type": "#microsoft.graph.fileAttachment",
                "name": item.name,
                "contentType": item.content_type or "application/octet-stream",
                "contentBytes": base64.b64encode(item.content_bytes).decode("ascii"),
            }
        )
    return out


def _build_graph_message(
    *,
    subject: str,
    body_html: str,
    body_text: str,
    to_addresses: list[str],
    cc_addresses: list[str] | None = None,
    bcc_addresses: list[str] | None = None,
    attachments: list[OutboundAttachment] | None = None,
) -> dict:
    content = body_html or body_text or ""
    content_type = "HTML" if body_html else "Text"
    message: dict[str, Any] = {
        "subject": sanitize_email_subject(subject),
        "body": {"contentType": content_type, "content": content},
        "toRecipients": _build_graph_recipients(to_addresses),
    }
    if cc_addresses:
        message["ccRecipients"] = _build_graph_recipients(cc_addresses)
    if bcc_addresses:
        message["bccRecipients"] = _build_graph_recipients(bcc_addresses)
    graph_attachments = _build_graph_attachments(attachments)
    if graph_attachments:
        message["attachments"] = graph_attachments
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
        attachments: list[OutboundAttachment] | None = None,
        existing_email_log: EmailLog | None = None,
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
            attachments=attachments,
        )

        company_email = get_company_mailbox_normalized() or self.mailbox
        sent_at = timezone.now()
        created_email_log = existing_email_log is None
        email_log = existing_email_log or EmailLog.objects.create(
            user=self.user,
            candidate=candidate,
            mailbox=self.mailbox or "",
            provider=EmailProviderChoice.OUTLOOK,
            message_id=f"sent-{candidate.pk}-{int(sent_at.timestamp())}",
            direction=DirectionChoice.OUTBOUND,
            sender=company_email or self.mailbox,
            recipient=",".join(to_list),
            cc=",".join(cc_addresses or []) or None,
            bcc=",".join(bcc_addresses or []) or None,
            subject=subject[:255],
            body_text=body_text or body_html,
            body_html=body_html or None,
            attachments=_attachment_metadata(attachments),
            sent_at=sent_at,
            is_read=True,
            metadata={"bulk_email_dispatch_state": "pre_send"},
        )
        if existing_email_log is not None:
            metadata = dict(email_log.metadata or {})
            metadata["bulk_email_dispatch_state"] = metadata.get("bulk_email_dispatch_state") or "pre_send"
            email_log.metadata = metadata
            email_log.save(update_fields=["metadata", "updated_at"])

        client_request_id = uuid.uuid4().hex
        try:
            response = self.client.send_mail(message, client_request_id=client_request_id)
        except Exception:
            if created_email_log:
                email_log.delete()
            raise
        response_request_id = response.headers.get("request-id", "")
        metadata = dict(email_log.metadata or {})
        metadata.update(
            {
                "bulk_email_dispatch_state": "accepted",
                "bulk_email_client_request_id": client_request_id,
                "bulk_email_graph_request_id": response_request_id,
            }
        )
        email_log.mailbox = self.mailbox or ""
        email_log.metadata = metadata
        email_log.sent_at = sent_at
        email_log.save(update_fields=["mailbox", "metadata", "sent_at", "updated_at"])
        log_bulk_email_event(
            logging.INFO,
            "graph_send_accepted",
            candidate_id=candidate.pk,
            graph_request_id=response_request_id or None,
            status="accepted",
        )

        try:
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
            if thread and email_log.thread_id != thread.pk:
                email_log.thread = thread
                email_log.save(update_fields=["thread", "updated_at"])
                ThreadAggregateService.refresh_threads(thread_ids={thread.pk})
        except Exception:
            logger.exception(
                "Thread resolution failed after Graph accepted email_log_id=%s candidate_id=%s",
                email_log.pk,
                candidate.pk,
            )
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
