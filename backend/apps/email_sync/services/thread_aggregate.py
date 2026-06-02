"""
Refresh denormalized ConversationThread summary fields from EmailLog rows.
"""

from __future__ import annotations

from django.db.models import Count, Max, Q

from apps.email_sync.models import ConversationThread, EmailLog
from core.enums import DirectionChoice


class ThreadAggregateService:
    @staticmethod
    def refresh_threads(*, thread_ids: set[int] | list[int]) -> int:
        if not thread_ids:
            return 0
        updated = 0
        for thread in ConversationThread.objects.filter(id__in=thread_ids):
            agg = EmailLog.objects.filter(thread_id=thread.pk).aggregate(
                last_at=Max("sent_at"),
                msg_count=Count("id"),
                unread=Count(
                    "id",
                    filter=Q(is_read=False, direction=DirectionChoice.INBOUND),
                ),
            )
            latest = (
                EmailLog.objects.filter(thread_id=thread.pk)
                .order_by("-sent_at")
                .only("body_text", "subject", "direction")
                .first()
            )
            preview = ""
            subject = thread.subject
            last_direction = thread.last_direction
            if latest:
                preview = (latest.body_text or "")[:2000]
                subject = latest.subject or subject
                last_direction = latest.direction or last_direction

            thread.last_message_at = agg["last_at"] or thread.last_message_at
            thread.message_count = agg["msg_count"] or 0
            thread.unread_count = agg["unread"] or 0
            thread.last_preview = preview
            thread.subject = (subject or "")[:255]
            thread.last_direction = last_direction or ""
            thread.save(
                update_fields=[
                    "last_message_at",
                    "message_count",
                    "unread_count",
                    "last_preview",
                    "subject",
                    "last_direction",
                    "updated_at",
                ]
            )
            updated += 1
        return updated

    @staticmethod
    def collect_thread_ids_from_parsed(parsed_list: list[dict]) -> set[int]:
        ids: set[int] = set()
        for row in parsed_list:
            thread = row.get("thread")
            if thread is not None and getattr(thread, "pk", None):
                ids.add(thread.pk)
        return ids
