"""
Email Sync Selectors
====================
Read/query helpers for email sync models.
"""

from django.utils import timezone

from apps.email_sync.models import (
    BulkEmailBatch,
    BulkEmailRecipient,
    ConversationThread,
    EmailLog,
    EmailSyncState,
    LinkedInRawData,
    TeamsChannelConfig,
)
from core.enums import DirectionChoice
from core.pagination.cursor import paginate_queryset


def get_email_log_queryset(*, user):
    """Return email logs visible to the user."""
    return EmailLog.objects.filter(user=user).order_by("-sent_at")


def get_email_log_by_message_id(*, message_id: str) -> EmailLog | None:
    """Return an email log by message id."""
    return EmailLog.objects.filter(message_id=message_id).first()


def list_candidate_email_threads(
    *,
    candidate,
    cursor: str | None = None,
    limit: int = 20,
    unread_only: bool = False,
    mailbox: str | None = None,
):
    qs = ConversationThread.objects.filter(candidate=candidate, is_active=True)
    if unread_only:
        qs = qs.filter(unread_count__gt=0)
    if mailbox:
        qs = qs.filter(mailbox=mailbox.strip())
    return paginate_queryset(
        qs,
        cursor=cursor,
        limit=limit,
        order_field="last_message_at",
        id_field="id",
    )


def get_thread_for_candidate(*, thread_id: int, candidate) -> ConversationThread | None:
    return ConversationThread.objects.filter(pk=thread_id, candidate=candidate).first()


def get_thread_by_id(*, thread_id: int) -> ConversationThread | None:
    return ConversationThread.objects.select_related("candidate").filter(pk=thread_id).first()


def list_thread_messages(
    *,
    thread: ConversationThread,
    candidate,
    cursor: str | None = None,
    limit: int = 20,
):
    qs = (
        EmailLog.objects.filter(thread=thread, candidate=candidate)
        .select_related("candidate", "user", "thread")
        .order_by("sent_at", "id")
    )
    return paginate_queryset(qs, cursor=cursor, limit=limit, order_field="sent_at", id_field="id")


def get_email_logs_for_candidate(
    *,
    candidate,
    direction: str | None = DirectionChoice.INBOUND,
):
    """
    Email thread for one candidate — newest first (DB only).

    direction: filter by inbound/outbound; None returns both directions.
    """
    qs = EmailLog.objects.filter(candidate=candidate).select_related("candidate", "user")
    if direction is not None:
        qs = qs.filter(direction=direction)
    return qs.order_by("-sent_at")


def get_linkedin_raw_data_queryset(*, user):
    """Return LinkedIn raw data rows sourced from the user's email logs."""
    return (
        LinkedInRawData.objects.filter(source_email_log__user=user)
        .select_related("source_email_log")
        .order_by("-created_at")
    )


def get_active_teams_channels():
    """Return active Teams channel configs."""
    return TeamsChannelConfig.objects.filter(is_active=True)


def get_sync_state(
    *,
    provider: str,
    mailbox: str,
    folder: str,
    user=None,
) -> EmailSyncState | None:
    """Return persisted sync cursor for mailbox/folder (optionally scoped to user)."""
    return EmailSyncState.objects.filter(
        provider=provider,
        mailbox=mailbox,
        folder=folder,
        user=user,
    ).first()


def get_or_create_sync_state(
    *,
    provider: str,
    mailbox: str,
    folder: str,
    user=None,
) -> EmailSyncState:
    """Get or create sync state row for a mailbox/folder."""
    state, _ = EmailSyncState.objects.get_or_create(
        provider=provider,
        mailbox=mailbox,
        folder=folder,
        user=user,
        defaults={"last_sync_status": "pending"},
    )
    return state


def clear_sync_cursors(state: EmailSyncState) -> None:
    """Clear delta and pagination cursors (full sync bootstrap)."""
    state.delta_link = None
    state.next_link = None
    state.save(update_fields=["delta_link", "next_link", "updated_at"])


def save_sync_cursor(
    state: EmailSyncState,
    *,
    delta_link: str | None = None,
    next_link: str | None = None,
    last_message_received_at=None,
    status: str = "ok",
    error: str | None = None,
) -> EmailSyncState:
    """Persist Graph cursors and sync metadata after a batch."""
    state.delta_link = delta_link
    state.next_link = next_link
    state.last_synced_at = timezone.now()
    if last_message_received_at is not None:
        state.last_message_received_at = last_message_received_at
    state.last_sync_status = status
    state.last_error = error
    state.save(
        update_fields=[
            "delta_link",
            "next_link",
            "last_synced_at",
            "last_message_received_at",
            "last_sync_status",
            "last_error",
            "updated_at",
        ],
    )
    return state


def get_bulk_email_batch_for_user(*, batch_id: int, user) -> BulkEmailBatch | None:
    return (
        BulkEmailBatch.objects.filter(pk=batch_id, created_by=user)
        .select_related("job", "job__lead", "merge_coordinator", "created_by")
        .first()
    )


def list_bulk_email_recipients(*, batch_id: int):
    return (
        BulkEmailRecipient.objects.filter(batch_id=batch_id)
        .select_related("candidate", "coordinator", "email_log", "batch", "batch__merge_coordinator")
        .order_by("id")
    )


def list_queued_bulk_email_batches(*, limit: int = 20):
    from apps.email_sync.choices import BulkEmailBatchStatus

    return (
        BulkEmailBatch.objects.filter(status__in=[BulkEmailBatchStatus.QUEUED, BulkEmailBatchStatus.PROCESSING])
        .select_related("created_by", "job", "job__lead", "merge_coordinator")
        .order_by("created_at")
        [:limit]
    )
