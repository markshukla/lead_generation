"""
Email identity normalization and participant extraction for sync matching.
"""

from __future__ import annotations

import re
from email.utils import parseaddr
from typing import Any, Iterable

from django.conf import settings

from apps.email_sync.utils import extract_recipients


def normalize_email(raw: str | None) -> str | None:
    """
    Lowercase, trim, RFC display-name unwrap.
    ``Hr <John.Doe@Gmail.com>`` → ``john.doe@gmail.com``
    """
    if raw is None:
        return None
    text = str(raw).strip()
    if not text:
        return None
    _, addr = parseaddr(text)
    if not addr:
        if "@" in text and " " not in text.strip():
            addr = text.strip()
        else:
            return None
    addr = addr.strip().lower()
    if not addr or "@" not in addr:
        return None
    return addr


def normalize_folder_name(folder: str | None) -> str:
    return (folder or "").strip()


def folders_equal(folder_a: str | None, folder_b: str | None) -> bool:
    return normalize_folder_name(folder_a).lower() == normalize_folder_name(folder_b).lower()


def get_outlook_inbox_folder() -> str:
    return getattr(settings, "OUTLOOK_INBOX_FOLDER", "Inbox").strip()


def get_outlook_sent_folder() -> str:
    return getattr(settings, "OUTLOOK_SENT_FOLDER", "SentItems").strip()


def get_company_mailbox_normalized() -> str | None:
    mailbox = (getattr(settings, "OUTLOOK_MAILBOX", "") or "").strip()
    return normalize_email(mailbox) or (mailbox.lower() if mailbox else None)


def get_company_sender_display(*, mailbox: str | None = None) -> str:
    label = (getattr(settings, "OUTLOOK_COMPANY_SENDER_LABEL", "") or "").strip()
    if label:
        return label
    mb = (mailbox or getattr(settings, "OUTLOOK_MAILBOX", "") or "").strip()
    if "@" in mb:
        return mb.split("@", 1)[0].replace(".", " ").title() or mb
    return mb or ""


def _folder_participant_field_groups() -> dict[str, tuple[str, ...]]:
    inbox = get_outlook_inbox_folder().lower()
    sent = get_outlook_sent_folder().lower()
    return {
        inbox: ("from", "sender", "replyTo", "to", "cc", "bcc"),
        sent: ("to", "cc", "bcc", "from"),
    }


def _graph_address_from_field(raw_payload: dict[str, Any], field: str) -> Iterable[str]:
    if field == "from":
        data = raw_payload.get("from", {}).get("emailAddress", {}) or {}
        addr = data.get("address")
        if addr:
            yield addr
        return
    if field == "sender":
        data = raw_payload.get("sender", {}).get("emailAddress", {}) or {}
        addr = data.get("address")
        if addr:
            yield addr
        return
    if field == "replyTo":
        for entry in raw_payload.get("replyTo") or []:
            if isinstance(entry, dict):
                addr = (entry.get("emailAddress") or {}).get("address")
                if addr:
                    yield addr
        return
    if field == "to":
        for addr in extract_recipients(raw_payload.get("toRecipients") or []):
            yield addr
        return
    if field == "cc":
        for addr in extract_recipients(raw_payload.get("ccRecipients") or []):
            yield addr
        return
    if field == "bcc":
        headers = raw_payload.get("internetMessageHeaders") or []
        from apps.email_sync.utils import extract_bcc_from_headers

        for addr in extract_bcc_from_headers(headers):
            yield addr
        for addr in extract_recipients(raw_payload.get("bccRecipients") or []):
            yield addr


def extract_participant_emails(
    raw_payload: dict[str, Any],
    *,
    folder: str | None = None,
) -> set[str]:
    """Collect normalized participant emails for candidate matching."""
    folder_key = normalize_folder_name(folder).lower()
    groups = _folder_participant_field_groups()
    fields = groups.get(folder_key)
    if not fields:
        fields = groups.get(get_outlook_inbox_folder().lower(), ("from", "to", "cc", "bcc"))

    company = get_company_mailbox_normalized()
    out: set[str] = set()
    for field in fields:
        for raw_addr in _graph_address_from_field(raw_payload, field):
            norm = normalize_email(raw_addr)
            if not norm:
                continue
            if company and norm == company:
                continue
            out.add(norm)
    return out


def extract_stored_row_participant_emails(
    *,
    sender: str | None,
    recipient: str | None,
    cc: str | None,
    bcc: str | None,
) -> set[str]:
    """Rebuild participant set from persisted EmailLog columns (backfill)."""
    company = get_company_mailbox_normalized()
    out: set[str] = set()

    def _add_raw(value: str | None) -> None:
        if not value:
            return
        for part in re.split(r"[,;]", str(value)):
            norm = normalize_email(part)
            if norm and (not company or norm != company):
                out.add(norm)

    _add_raw(sender)
    _add_raw(recipient)
    _add_raw(cc)
    _add_raw(bcc)
    return out


_SUBJECT_PREFIX_RE = re.compile(r"^(re|fwd|fw):\s*", re.IGNORECASE)


def normalize_subject(subject: str | None) -> str:
    """Strip Re:/Fwd: prefixes for thread fallback grouping."""
    s = (subject or "").strip()
    while s:
        next_s = _SUBJECT_PREFIX_RE.sub("", s).strip()
        if next_s == s:
            break
        s = next_s
    return s.lower()[:255]


def extract_rfc_message_id_from_header(value: str | None) -> str:
    """Extract normalized id from Message-ID / In-Reply-To header value."""
    if not value:
        return ""
    text = str(value).strip()
    match = re.search(r"<([^>]+)>", text)
    if match:
        return match.group(1).strip().lower()[:512]
    return text.lower()[:512]


def parse_internet_message_headers(headers: list | None) -> dict[str, str]:
    """Parse Message-ID, In-Reply-To, References from Graph internetMessageHeaders."""
    out = {"message_id": "", "in_reply_to": "", "references": ""}
    for header in headers or []:
        if not isinstance(header, dict):
            continue
        name = (header.get("name") or "").lower()
        value = (header.get("value") or "").strip()
        if name == "message-id":
            out["message_id"] = extract_rfc_message_id_from_header(value)
        elif name == "in-reply-to":
            out["in_reply_to"] = extract_rfc_message_id_from_header(value)
        elif name == "references":
            out["references"] = value
    return out


def parse_references_chain(references: str | None) -> list[str]:
    """Return normalized message ids from References header."""
    if not references:
        return []
    ids: list[str] = []
    for match in re.finditer(r"<([^>]+)>", references):
        norm = match.group(1).strip().lower()
        if norm:
            ids.append(norm)
    if not ids and references.strip():
        for part in references.split():
            norm = extract_rfc_message_id_from_header(part)
            if norm:
                ids.append(norm)
    return ids


def resolve_message_direction(*, sender_email: str | None) -> str:
    from core.enums import DirectionChoice

    mailbox_norm = get_company_mailbox_normalized()
    from_norm = normalize_email(sender_email)
    if from_norm and mailbox_norm and from_norm == mailbox_norm:
        return DirectionChoice.OUTBOUND
    return DirectionChoice.INBOUND
