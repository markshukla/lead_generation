"""
Outlook Email Service
=====================
Microsoft Graph delta sync with batched bulk_create (Phase 1 production-ready).
"""

import logging
from datetime import datetime
from typing import Any, Dict, List, Optional

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.leads.models import Lead
from apps.email_sync import selectors as email_selectors
from apps.email_sync.providers.outlook_client import (
    DeltaTokenExpiredError,
    MicrosoftGraphClient,
    OutlookGraphAPIError,
)
from apps.email_sync.services.attachment_service import AttachmentParserService
from apps.email_sync.services.base_service import BaseEmailService
from apps.email_sync.services.candidate_email_matcher import CandidateEmailMatcher
from apps.email_sync.services.sync_result import SyncResult
from apps.email_sync.services.thread_aggregate import ThreadAggregateService
from apps.email_sync.services.thread_resolver import ThreadResolver
from apps.email_sync.utils import (
    extract_all_recipients,
    extract_ip_and_location,
    get_email_body_text,
    safe_ip,
)
from apps.email_sync.utils.email_identity import (
    extract_participant_emails,
    get_outlook_inbox_folder,
    normalize_email,
    parse_internet_message_headers,
    resolve_message_direction,
)
from core.enums import EmailProviderChoice

logger = logging.getLogger(__name__)

_GRAPH_FILE_ATTACHMENT = "#microsoft.graph.fileattachment"


def _is_graph_file_attachment(att: Dict[str, Any]) -> bool:
    odata_type = (att.get("@odata.type") or "").lower()
    return "fileattachment" in odata_type


def _build_outlook_attachment_metadata(graph_attachments: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Normalize Graph attachment list into EmailLog.attachments metadata."""
    out: List[Dict[str, Any]] = []
    for att in graph_attachments or []:
        if not _is_graph_file_attachment(att):
            continue
        if att.get("isInline"):
            continue
        att_id = att.get("id")
        name = att.get("name") or "unnamed"
        if not att_id:
            continue
        out.append(
            {
                "id": att_id,
                "name": name,
                "size": att.get("size", 0),
                "content_type": att.get("contentType") or "",
                "stored_path": None,
            }
        )
    return out


def _is_removed_item(raw_payload: Dict[str, Any]) -> bool:
    return bool(raw_payload.get("@removed"))


class OutlookService(BaseEmailService):
    provider_name = EmailProviderChoice.OUTLOOK

    def __init__(self, user, direction=None):
        self.user = user
        self.client = MicrosoftGraphClient()
        self.mailbox = self.client.mailbox

    def fetch_emails(self, folder=None, max_pages=None):
        """Legacy full fetch — retained for compatibility; prefer run_delta_sync."""
        folder = folder or get_outlook_inbox_folder()
        max_pages = max_pages or getattr(settings, "DEFAULT_SYNC_MAX_PAGES", 5)
        yield from self.client.fetch_message_stream(folder=folder, max_pages=max_pages)

    def run_delta_sync(
        self,
        *,
        folder: str | None = None,
        mode: str = "incremental",
        max_pages: int | None = None,
    ) -> SyncResult:
        """
        Incremental Outlook sync via Microsoft Graph delta API.

        ``mode``: ``incremental`` (default) or ``full`` (clears cursors only when
        starting a fresh bootstrap; resumes ``next_link`` when mid-pagination).
        """
        folder = (folder or get_outlook_inbox_folder()).strip()
        max_pages = max_pages if max_pages is not None else getattr(
            settings, "OUTLOOK_MAX_PAGES_PER_SYNC", 2
        )
        page_size = getattr(settings, "OUTLOOK_PAGE_SIZE", 25)
        snippet_len = getattr(settings, "SYNC_BODY_SNIPPET_LENGTH", 2000)

        matcher = CandidateEmailMatcher()
        matcher.load_index(user=self.user)

        thread_resolver = ThreadResolver()
        candidate_ids = list({c.pk for c in matcher._email_to_candidate.values()})  # noqa: SLF001
        thread_resolver.preload_for_candidates(candidate_ids)

        state = email_selectors.get_or_create_sync_state(
            provider=self.provider_name,
            mailbox=self.mailbox,
            folder=folder,
            user=self.user,
        )

        if mode == "full":
            if state.next_link:
                logger.info(
                    "Full sync resuming from stored next_link — cursors preserved for complete coverage."
                )
            else:
                email_selectors.clear_sync_cursors(state)
            state.refresh_from_db()

        auto_paginate = getattr(settings, "OUTLOOK_SYNC_AUTO_PAGINATE", True)
        max_rounds = getattr(settings, "OUTLOOK_SYNC_MAX_ROUNDS_PER_REQUEST", 50)

        result = SyncResult(mode=mode)
        rebootstrap_done = False

        def _start_cursors() -> tuple[str | None, str | None]:
            state.refresh_from_db()
            if state.next_link:
                return None, state.next_link
            if mode == "incremental" or result.mode == "incremental_rebootstrap":
                return state.delta_link, None
            return None, None

        def _merge_bulk(bulk_result) -> None:
            result.created += bulk_result.created
            result.updated += bulk_result.updated
            result.skipped += bulk_result.skipped
            result.content_changed += bulk_result.content_changed
            if bulk_result.created_ids:
                result.created_ids = (result.created_ids or []) + bulk_result.created_ids
            if bulk_result.updated_ids:
                result.updated_ids = (result.updated_ids or []) + bulk_result.updated_ids
            if bulk_result.content_changed_ids:
                result.content_changed_ids = (
                    (result.content_changed_ids or []) + bulk_result.content_changed_ids
                )

        def _run_round(delta_link: str | None, next_link: str | None) -> tuple[bool, str | None, str | None]:
            """Returns (token_expired, final_delta_link, final_next_link)."""
            token_expired = False
            final_delta: str | None = None
            final_next: str | None = None
            latest_received = state.last_message_received_at

            try:
                pages = self.client.iter_delta_message_pages(
                    folder=folder,
                    delta_link=delta_link,
                    next_link=next_link,
                    max_pages=max_pages,
                    page_size=page_size,
                )
            except DeltaTokenExpiredError:
                return True, None, None
            except OutlookGraphAPIError as exc:
                if (delta_link or next_link) and "ErrorInvalidIdMalformed" in str(exc):
                    logger.warning("Outlook sync cursor invalid — re-bootstrapping.")
                    return True, None, None
                raise

            for page in pages:
                active_raw: List[Dict[str, Any]] = []
                removed_ids: List[str] = []

                for item in page.messages:
                    if not isinstance(item, dict):
                        continue
                    if _is_removed_item(item):
                        mid = item.get("id")
                        if mid:
                            removed_ids.append(mid)
                    else:
                        active_raw.append(item)

                parsed_batch: List[Dict[str, Any]] = []
                for raw in active_raw:
                    parsed = self.parse_payload_lightweight(
                        raw,
                        folder=folder,
                        max_body_length=snippet_len,
                        matcher=matcher,
                        thread_resolver=thread_resolver,
                    )
                    if parsed:
                        parsed_batch.append(parsed)

                with transaction.atomic():
                    deleted = self.bulk_delete_by_message_ids(removed_ids)
                    bulk_result = self.bulk_process_emails(parsed_batch)
                    thread_ids = ThreadAggregateService.collect_thread_ids_from_parsed(
                        parsed_batch
                    )
                    if thread_ids:
                        ThreadAggregateService.refresh_threads(thread_ids=thread_ids)

                result.fetched += len(active_raw) + len(removed_ids)
                result.deleted += deleted
                _merge_bulk(bulk_result)
                self._enrich_attachments_after_bulk(parsed_batch, bulk_result)

                for p in parsed_batch:
                    sent = p.get("sent_at")
                    if sent and (latest_received is None or sent > latest_received):
                        latest_received = sent

                if page.delta_link:
                    final_delta = page.delta_link
                    final_next = None
                elif page.next_link:
                    final_delta = None
                    final_next = page.next_link

            if final_delta or final_next is not None:
                email_selectors.save_sync_cursor(
                    state,
                    delta_link=final_delta,
                    next_link=final_next,
                    last_message_received_at=latest_received,
                    status="ok",
                    error=None,
                )
                result.delta_link_updated = bool(final_delta)
                result.next_page_pending = bool(final_next)
                result.last_synced_at = state.last_synced_at

            return token_expired, final_delta, final_next

        rounds = 0
        while rounds < max_rounds:
            start_delta, start_next = _start_cursors()
            token_expired, _, _ = _run_round(start_delta, start_next)
            rounds += 1
            result.rounds_processed = rounds

            if token_expired and mode == "incremental" and not rebootstrap_done:
                logger.warning("Outlook delta token expired — re-bootstrapping full delta round.")
                email_selectors.clear_sync_cursors(state)
                state.refresh_from_db()
                result.mode = "incremental_rebootstrap"
                rebootstrap_done = True
                _run_round(None, None)
                rounds += 1
                result.rounds_processed = rounds

            if not result.next_page_pending or not auto_paginate:
                break

        result.coverage_complete = not result.next_page_pending

        result.message = (
            f"Outlook {folder} sync ({result.mode}): "
            f"{result.created} created, {result.updated} updated "
            f"({result.content_changed} content-changed), "
            f"{result.skipped} skipped, {result.deleted} deleted, "
            f"{result.rounds_processed} round(s)."
        )
        if result.next_page_pending:
            result.message += " More pages pending — run sync again to continue."
        elif result.coverage_complete:
            result.message += " Inbox delta coverage complete for this folder."
        logger.info("%s", result.message)
        return result

    def parse_payload_lightweight(
        self,
        raw_payload: Dict[str, Any],
        *,
        folder: str | None = None,
        max_body_length: int | None = None,
        matcher: CandidateEmailMatcher | None = None,
        thread_resolver: ThreadResolver | None = None,
    ) -> Optional[Dict[str, Any]]:
        """Metadata-only parse for sync — candidate match + per-message direction."""
        message_id = raw_payload.get("id")
        if not message_id:
            return None

        sender_data = raw_payload.get("from", {}).get("emailAddress", {}) or {}
        sender_email = sender_data.get("address") or ""
        if not sender_email:
            return None

        to_list, cc_list, header_bcc_list = extract_all_recipients(raw_payload)
        snippet_len = max_body_length or getattr(settings, "SYNC_BODY_SNIPPET_LENGTH", 2000)
        body_text = get_email_body_text(raw_payload, max_length=snippet_len)

        timestamp_str = raw_payload.get("receivedDateTime") or raw_payload.get("sentDateTime")
        sent_at = timezone.now()
        if timestamp_str:
            try:
                sent_at = datetime.fromisoformat(timestamp_str.replace("Z", "+00:00"))
            except ValueError:
                pass

        headers_list = raw_payload.get("internetMessageHeaders", []) or []
        raw_ip, location = extract_ip_and_location(headers_list)
        ip_addr = safe_ip(raw_ip)

        participants = extract_participant_emails(raw_payload, folder=folder)
        candidate = matcher.match_candidate(participants) if matcher else None
        direction = resolve_message_direction(sender_email=sender_email)

        headers = parse_internet_message_headers(raw_payload.get("internetMessageHeaders"))
        conversation_id = (raw_payload.get("conversationId") or "").strip()
        is_read = bool(raw_payload.get("isRead", False))

        thread = None
        if thread_resolver and candidate:
            thread = thread_resolver.resolve_or_create_thread(
                candidate=candidate,
                mailbox=self.mailbox or "",
                provider=self.provider_name,
                subject=(raw_payload.get("subject") or "(No Subject)")[:255],
                sent_at=sent_at,
                body_preview=body_text[:500] if body_text else "",
                direction=direction,
                internet_message_id=headers.get("message_id", ""),
                in_reply_to=headers.get("in_reply_to", ""),
                references=headers.get("references", ""),
                conversation_id=conversation_id,
            )

        has_attachments = bool(raw_payload.get("hasAttachments"))

        return {
            "user": self.user,
            "lead": None,
            "candidate": candidate,
            "thread": thread,
            "message_id": message_id,
            "internet_message_id": headers.get("message_id", ""),
            "in_reply_to": headers.get("in_reply_to", ""),
            "references": headers.get("references", ""),
            "conversation_id": conversation_id,
            "is_read": is_read,
            "sync_version": 1,
            "metadata": {},
            "direction": direction,
            "sender": normalize_email(sender_email) or sender_email,
            "recipient": ",".join(to_list),
            "cc": ",".join(cc_list),
            "bcc": ",".join(header_bcc_list),
            "subject": (raw_payload.get("subject") or "(No Subject)")[:255],
            "body_text": body_text,
            "attachments": [],
            "_graph_has_attachments": has_attachments,
            "sent_at": sent_at,
            "ip_address": ip_addr,
            "location": location or "",
            "mailbox": self.mailbox or "",
            "ip_country": None,
            "ip_region": None,
            "ip_city": None,
            "ip_postal_code": None,
            "ip_latitude": None,
            "ip_longitude": None,
            "ip_timezone": None,
        }

    def parse_payload(self, raw_payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Full parse for legacy single-email paths."""
        matcher = CandidateEmailMatcher()
        matcher.load_index(user=self.user)
        parsed = self.parse_payload_lightweight(
            raw_payload,
            folder=get_outlook_inbox_folder(),
            max_body_length=getattr(settings, "MAX_EMAIL_BODY_LENGTH", 50_000),
            matcher=matcher,
        )
        if not parsed:
            return None

        from apps.leads import selectors as lead_selectors

        sender_email = parsed.get("sender")
        if sender_email:
            parsed["lead"] = lead_selectors.get_lead_by_email(email=sender_email)

        if raw_payload.get("hasAttachments"):
            parsed["attachments"] = [
                {
                    "id": None,
                    "name": None,
                    "size": None,
                    "content_type": None,
                    "stored_path": None,
                    "enrichment_pending": True,
                }
            ]
        return parsed

    @transaction.atomic
    def bulk_process_emails(self, parsed_list: List[Dict[str, Any]]):
        """Bulk insert/update with batched lead resolution."""
        from apps.email_sync.services.bulk_email_result import BulkEmailProcessResult

        if not parsed_list:
            return BulkEmailProcessResult()

        senders = {p["sender"].lower() for p in parsed_list if p.get("sender")}
        leads_by_email: Dict[str, Lead] = {}
        if senders:
            for lead in Lead.objects.filter(email__in=senders):
                if lead.email:
                    leads_by_email[lead.email.lower()] = lead

        for parsed in parsed_list:
            sender = (parsed.get("sender") or "").lower()
            if sender and sender in leads_by_email:
                parsed["lead"] = leads_by_email[sender]

        return super().bulk_process_emails(parsed_list)

    def _enrich_attachments_after_bulk(
        self,
        parsed_batch: List[Dict[str, Any]],
        bulk_result,
    ) -> None:
        """Download Graph attachments, upload to S3, and persist metadata on EmailLog."""
        pending_message_ids = [
            p["message_id"]
            for p in parsed_batch
            if p.get("message_id") and p.get("_graph_has_attachments")
        ]
        if not pending_message_ids:
            return

        from apps.email_sync.models import EmailLog

        email_logs = {
            log.message_id: log
            for log in EmailLog.objects.filter(message_id__in=pending_message_ids)
        }
        enriched = 0
        for message_id in pending_message_ids:
            email_log = email_logs.get(message_id)
            if not email_log:
                logger.warning(
                    "Attachment enrichment skipped — EmailLog not found message_id=%s",
                    message_id,
                )
                continue
            try:
                if self._sync_attachments_for_email_log(email_log):
                    enriched += 1
            except Exception as exc:
                logger.exception(
                    "Attachment enrichment failed email_log_id=%s message_id=%s: %s",
                    email_log.pk,
                    message_id,
                    exc,
                )
        if enriched:
            logger.info(
                "Outlook attachment enrichment completed count=%s message_ids=%s",
                enriched,
                pending_message_ids,
            )

    def _sync_attachments_for_email_log(self, email_log) -> bool:
        """
        Fetch attachments from Graph, save metadata, upload allowed files to S3.

        Returns True when at least one attachment metadata row was persisted.
        """
        message_id = email_log.message_id
        graph_attachments = self.client.list_message_attachments(message_id)
        metadata = _build_outlook_attachment_metadata(graph_attachments)
        if not metadata:
            logger.info(
                "No file attachments to persist email_log_id=%s message_id=%s has_graph_flag=%s graph_count=%s",
                email_log.pk,
                message_id,
                True,
                len(graph_attachments),
            )
            return False

        existing_by_id = {
            (att.get("id")): att
            for att in (email_log.attachments or [])
            if att.get("id")
        }
        merged: List[Dict[str, Any]] = []
        for item in metadata:
            prior = existing_by_id.get(item["id"])
            if prior and prior.get("stored_path"):
                merged.append(prior)
            else:
                merged.append(item)

        logger.info(
            "Database save started email_log_id=%s attachment_count=%s",
            email_log.pk,
            len(merged),
        )
        email_log.attachments = merged
        email_log.save(update_fields=["attachments", "updated_at"])
        logger.info(
            "Database save completed email_log_id=%s attachment_count=%s",
            email_log.pk,
            len(merged),
        )

        def _get_bytes(att: Dict[str, Any]) -> bytes | None:
            if att.get("stored_path"):
                return None
            return self.client.fetch_single_attachment_bytes(message_id, att["id"])

        AttachmentParserService.process_email_attachment_items(
            email_log,
            merged,
            provider_label="OutlookService",
            get_bytes=_get_bytes,
        )
        return True
