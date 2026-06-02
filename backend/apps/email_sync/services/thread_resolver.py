"""
Provider-agnostic conversation thread resolution at sync/send time.
"""

from __future__ import annotations

import logging
import uuid
from typing import Any

from apps.candidates.models import Candidate
from apps.email_sync.models import ConversationThread, EmailLog
from apps.email_sync.utils.email_identity import (
    normalize_subject,
    parse_references_chain,
)
from core.enums import DirectionChoice, EmailProviderChoice

logger = logging.getLogger(__name__)


class ThreadResolver:
    """Resolve or create ConversationThread rows for parsed email batches."""

    def __init__(self) -> None:
        self._internet_to_thread: dict[str, ConversationThread] = {}
        self._conv_to_thread: dict[tuple[str, int, str], ConversationThread] = {}
        self._subject_to_thread: dict[tuple[str, int, str], ConversationThread] = {}
        self._thread_key_to_thread: dict[tuple[int, str, str], ConversationThread] = {}

    def preload_for_candidates(self, candidate_ids: list[int]) -> None:
        """Load existing internet_message_id → thread mappings for batch candidates."""
        if not candidate_ids:
            return
        rows = (
            EmailLog.objects.filter(
                candidate_id__in=candidate_ids,
                internet_message_id__gt="",
                thread_id__isnull=False,
            )
            .select_related("thread")
            .only("internet_message_id", "thread_id", "thread")
        )
        for row in rows.iterator(chunk_size=500):
            if row.internet_message_id and row.thread:
                self._internet_to_thread[row.internet_message_id] = row.thread

    def _cache_thread(self, thread: ConversationThread) -> None:
        key = (thread.candidate_id, thread.mailbox or "", thread.thread_key)
        self._thread_key_to_thread[key] = thread
        conv_id = (thread.metadata or {}).get("conversation_id", "")
        if conv_id:
            self._conv_to_thread[(conv_id, thread.candidate_id, thread.mailbox or "")] = thread
        if thread.subject_normalized:
            self._subject_to_thread[
                (thread.subject_normalized, thread.candidate_id, thread.mailbox or "")
            ] = thread

    def _find_by_internet_id(self, internet_id: str) -> ConversationThread | None:
        if not internet_id:
            return None
        if internet_id in self._internet_to_thread:
            return self._internet_to_thread[internet_id]
        log = (
            EmailLog.objects.filter(internet_message_id=internet_id, thread_id__isnull=False)
            .select_related("thread")
            .first()
        )
        if log and log.thread:
            self._internet_to_thread[internet_id] = log.thread
            return log.thread
        return None

    def _find_by_references(self, references: str | None) -> ConversationThread | None:
        for ref_id in parse_references_chain(references):
            thread = self._find_by_internet_id(ref_id)
            if thread:
                return thread
        return None

    def _find_by_conversation_id(
        self,
        conversation_id: str,
        candidate_id: int,
        mailbox: str,
    ) -> ConversationThread | None:
        if not conversation_id:
            return None
        key = (conversation_id, candidate_id, mailbox)
        if key in self._conv_to_thread:
            return self._conv_to_thread[key]
        thread = ConversationThread.objects.filter(
            candidate_id=candidate_id,
            mailbox=mailbox,
            metadata__conversation_id=conversation_id,
        ).first()
        if thread:
            self._conv_to_thread[key] = thread
        return thread

    def _find_by_subject_fallback(
        self,
        subject_normalized: str,
        candidate_id: int,
        mailbox: str,
    ) -> ConversationThread | None:
        if not subject_normalized:
            return None
        key = (subject_normalized, candidate_id, mailbox)
        if key in self._subject_to_thread:
            return self._subject_to_thread[key]
        thread = ConversationThread.objects.filter(
            candidate_id=candidate_id,
            mailbox=mailbox,
            subject_normalized=subject_normalized,
        ).order_by("-last_message_at").first()
        if thread:
            self._subject_to_thread[key] = thread
        return thread

    def _create_thread(
        self,
        *,
        candidate: Candidate,
        mailbox: str,
        provider: str,
        subject: str,
        subject_normalized: str,
        last_message_at,
        last_preview: str,
        last_direction: str,
        conversation_id: str = "",
    ) -> ConversationThread:
        thread_key = str(uuid.uuid4())
        meta: dict[str, Any] = {}
        if conversation_id:
            meta["conversation_id"] = conversation_id
        thread = ConversationThread.objects.create(
            candidate=candidate,
            provider=provider or EmailProviderChoice.OUTLOOK,
            mailbox=mailbox or "",
            thread_key=thread_key,
            subject=(subject or "")[:255],
            subject_normalized=subject_normalized[:255],
            last_message_at=last_message_at,
            last_preview=(last_preview or "")[:2000],
            last_direction=last_direction or DirectionChoice.INBOUND,
            unread_count=0,
            message_count=0,
            metadata=meta,
        )
        self._cache_thread(thread)
        if conversation_id:
            self._conv_to_thread[(conversation_id, candidate.pk, mailbox or "")] = thread
        if subject_normalized:
            self._subject_to_thread[(subject_normalized, candidate.pk, mailbox or "")] = thread
        return thread

    def resolve_or_create_thread(
        self,
        *,
        candidate: Candidate | None,
        mailbox: str,
        provider: str,
        subject: str,
        sent_at,
        body_preview: str,
        direction: str,
        internet_message_id: str = "",
        in_reply_to: str = "",
        references: str = "",
        conversation_id: str = "",
    ) -> ConversationThread | None:
        if not candidate:
            return None

        thread: ConversationThread | None = None
        if in_reply_to:
            thread = self._find_by_internet_id(in_reply_to)
        if not thread and references:
            thread = self._find_by_references(references)
        if not thread and conversation_id:
            thread = self._find_by_conversation_id(
                conversation_id, candidate.pk, mailbox or ""
            )
        subject_norm = normalize_subject(subject)
        if not thread:
            thread = self._find_by_subject_fallback(
                subject_norm, candidate.pk, mailbox or ""
            )

        if not thread:
            thread = self._create_thread(
                candidate=candidate,
                mailbox=mailbox,
                provider=provider,
                subject=subject,
                subject_normalized=subject_norm,
                last_message_at=sent_at,
                last_preview=body_preview,
                last_direction=direction,
                conversation_id=conversation_id,
            )
        else:
            lookup = (thread.candidate_id, thread.mailbox or "", thread.thread_key)
            self._thread_key_to_thread[lookup] = thread

        if internet_message_id:
            self._internet_to_thread[internet_message_id] = thread
        return thread
