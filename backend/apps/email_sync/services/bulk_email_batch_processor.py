"""
Process queued bulk email recipients via SharedMailboxSender.
"""

from __future__ import annotations

import logging

from django.db import transaction
from django.core.exceptions import ValidationError
from django.utils import timezone

from apps.authentication.models import User
from apps.email_sync.choices import (
    BulkEmailErrorCode,
    BulkEmailBatchStatus,
    BulkEmailMergeMode,
    BulkEmailRecipientStatus,
    BulkEmailSkipReason,
)
from apps.email_sync.models import BulkEmailBatch, BulkEmailRecipient, EmailLog
from apps.email_sync.config import EmailConfigurationError, EmailProviderFactory
from apps.email_sync.providers.outlook_client import OutlookGraphAPIError
from apps.email_sync.services.bulk_email_attachment_service import load_attachments_for_recipient
from apps.email_sync.services.bulk_email_batch_service import BulkEmailBatchService
from apps.email_sync.services.bulk_email_error_service import (
    classify_exception,
    error_code_for_attachment_skip,
    user_message_for_code,
)
from apps.email_sync.services.bulk_email_logging import bulk_email_timer, log_bulk_email_event
from apps.email_sync.services.bulk_email_joining_validation import (
    joining_validation_error_message,
    validate_bulk_email_joining_requirements,
)
from apps.email_sync.services.bulk_email_merge_service import (
    apply_merge_tags,
    build_merge_context,
    resolve_job_for_bulk_email,
)
from apps.email_sync.services.bulk_email_security_service import sanitize_email_subject
from apps.email_sync.services.outlook_mail_sender import build_bulk_email_log_message_id
from apps.email_sync.services.shared_mailbox_sender import SharedMailboxSender
from apps.email_sync.utils.email_identity import get_company_mailbox_normalized
from core.enums import DirectionChoice, EmailProviderChoice

logger = logging.getLogger(__name__)


class BulkEmailBatchProcessor:
    def __init__(self, *, user: User | None = None):
        self._user = user
        self._sender: SharedMailboxSender | None = None

    @property
    def sender(self) -> SharedMailboxSender:
        if self._sender is None:
            raise RuntimeError("Bulk email sender is not initialized.")
        return self._sender

    def _ensure_sender(self) -> None:
        if self._sender is None:
            sender = EmailProviderFactory.get_sender(user=self._user)
            if not isinstance(sender, SharedMailboxSender):
                raise RuntimeError("Unsupported email sender implementation.")
            self._sender = sender

    def _fail_batch_not_configured(self, *, batch_id: int, exc: EmailConfigurationError) -> None:
        error_code = BulkEmailErrorCode.EMAIL_NOT_CONFIGURED
        message = user_message_for_code(error_code)
        logger.warning(
            "Bulk email batch %s aborted; email not configured. Missing: %s",
            batch_id,
            ", ".join(exc.missing_settings),
        )
        recipients = BulkEmailRecipient.objects.filter(
            batch_id=batch_id,
            status__in=[BulkEmailRecipientStatus.QUEUED, BulkEmailRecipientStatus.SENDING],
        )
        for recipient in recipients:
            self._mark_recipient_failed(
                recipient=recipient,
                error_code=error_code,
                message=message,
            )
        BulkEmailBatchService.refresh_counts(batch_id=batch_id)

    def process(self, batch_id: int, *, limit: int = 50) -> int:
        batch = (
            BulkEmailBatch.objects.select_related("job", "job__lead", "merge_coordinator")
            .filter(pk=batch_id)
            .first()
        )
        if not batch:
            logger.warning("Bulk email batch %s not found; skipping processing", batch_id)
            return 0
        if batch.status == BulkEmailBatchStatus.CANCELLED:
            log_bulk_email_event(
                logging.INFO,
                "batch_cancelled_skip",
                batch_id=batch_id,
                status=batch.status,
            )
            return 0

        recovered = BulkEmailBatchService.recover_stale_sending_recipients(batch_id=batch_id)
        if recovered:
            log_bulk_email_event(
                logging.INFO,
                "stale_sending_recovered",
                batch_id=batch_id,
                recovered=recovered,
            )
            BulkEmailBatchService.refresh_counts(batch_id=batch_id)
            batch.refresh_from_db()

        log_bulk_email_event(
            logging.INFO,
            "batch_pass_started",
            batch_id=batch_id,
            status=batch.status,
        )

        try:
            self._ensure_sender()
        except EmailConfigurationError as exc:
            self._fail_batch_not_configured(batch_id=batch_id, exc=exc)
            return 0

        processed = 0
        for _ in range(limit):
            recipient = self._claim_next_recipient(batch_id=batch_id)
            if recipient is None:
                break
            self._process_recipient(batch=batch, recipient=recipient)
            processed += 1

        BulkEmailBatchService.refresh_counts(batch_id=batch_id)
        batch.refresh_from_db()
        log_bulk_email_event(
            logging.INFO,
            "batch_pass_finished",
            batch_id=batch_id,
            status=batch.status,
            sent=batch.sent_count,
            failed=batch.failed_count,
            skipped=batch.skipped_count,
            processed=processed,
        )
        return processed

    def _claim_next_recipient(self, *, batch_id: int) -> BulkEmailRecipient | None:
        with transaction.atomic():
            row = (
                BulkEmailRecipient.objects.select_for_update(skip_locked=True)
                .filter(batch_id=batch_id, status=BulkEmailRecipientStatus.QUEUED)
                .order_by("id")
                .first()
            )
            if row is None:
                return None
            row.status = BulkEmailRecipientStatus.SENDING
            row.attempts += 1
            row.save(update_fields=["status", "attempts", "updated_at"])

        return (
            BulkEmailRecipient.objects.select_related(
                "candidate",
                "batch",
                "batch__merge_coordinator",
                "batch__job",
                "batch__job__lead",
                "coordinator",
            )
            .filter(pk=row.pk)
            .first()
        )

    def _resolve_merge_coordinator(self, *, batch: BulkEmailBatch, recipient: BulkEmailRecipient) -> User | None:
        if batch.merge_mode == BulkEmailMergeMode.SELECTED_COORDINATOR:
            return batch.merge_coordinator
        if batch.job_id:
            from apps.email_sync.services.bulk_email_coordinator_service import (
                resolve_per_candidate_coordinator,
            )

            live = resolve_per_candidate_coordinator(
                candidate_id=recipient.candidate_id,
                coordinator_id=None,
                job_id=batch.job_id,
            )
            if live is not None:
                return live
        return recipient.coordinator

    def _mark_recipient_failed(
        self,
        *,
        recipient: BulkEmailRecipient,
        error_code: str,
        message: str,
    ) -> None:
        recipient.status = BulkEmailRecipientStatus.FAILED
        recipient.error_code = error_code
        recipient.error_message = message[:2000]
        recipient.save(update_fields=["status", "error_code", "error_message", "updated_at"])

    def _mark_recipient_skipped(
        self,
        *,
        recipient: BulkEmailRecipient,
        skip_reason: str,
        error_code: str,
        error_message: str = "",
    ) -> None:
        recipient.status = BulkEmailRecipientStatus.SKIPPED
        recipient.skip_reason = skip_reason
        recipient.error_code = error_code
        recipient.error_message = error_message
        recipient.save(
            update_fields=["status", "skip_reason", "error_code", "error_message", "updated_at"]
        )

    def _create_pending_email_log(
        self,
        *,
        batch: BulkEmailBatch,
        recipient: BulkEmailRecipient,
        candidate,
        subject: str,
        body_html: str,
        to_addresses: list[str],
        cc_addresses: list[str],
        bcc_addresses: list[str],
        attachments,
    ) -> EmailLog:
        sent_at = timezone.now()
        attachment_meta = [
            {"name": item.name, "size": len(item.content_bytes), "contentType": item.content_type}
            for item in (attachments or [])
        ]
        return EmailLog.objects.create(
            user=self.sender._mailer.user,
            candidate=candidate,
            mailbox=self.sender._mailer.mailbox or "",
            provider=EmailProviderChoice.OUTLOOK,
            message_id=build_bulk_email_log_message_id(
                batch_id=batch.pk,
                recipient_id=recipient.pk,
                attempt=recipient.attempts,
            ),
            direction=DirectionChoice.OUTBOUND,
            sender=get_company_mailbox_normalized() or self.sender._mailer.mailbox,
            recipient=",".join(to_addresses),
            cc=",".join(cc_addresses) or None,
            bcc=",".join(bcc_addresses) or None,
            subject=subject[:255],
            body_text=body_html,
            body_html=body_html or None,
            attachments=attachment_meta,
            sent_at=sent_at,
            is_read=True,
            metadata={
                "bulk_email_batch_id": batch.pk,
                "bulk_email_recipient_id": recipient.pk,
                "bulk_email_dispatch_state": "pre_send",
            },
        )

    def _has_accepted_email_log(self, recipient: BulkEmailRecipient) -> bool:
        if recipient.email_log_id is None:
            return False
        metadata = recipient.email_log.metadata or {}
        return metadata.get("bulk_email_dispatch_state") == "accepted"

    def _cleanup_pending_email_log(self, recipient: BulkEmailRecipient) -> None:
        if recipient.email_log_id is None:
            return
        metadata = recipient.email_log.metadata or {}
        if metadata.get("bulk_email_dispatch_state") == "accepted":
            return
        recipient.email_log.delete()
        recipient.email_log = None
        recipient.save(update_fields=["email_log", "updated_at"])

    def _process_recipient(self, *, batch: BulkEmailBatch, recipient: BulkEmailRecipient) -> None:
        batch_id = batch.pk
        recipient_id = recipient.pk
        log_bulk_email_event(
            logging.INFO,
            "recipient_processing_started",
            batch_id=batch_id,
            recipient_id=recipient_id,
            candidate_id=recipient.candidate_id,
            status=recipient.status,
        )

        try:
            candidate = recipient.candidate
            try:
                validate_bulk_email_joining_requirements(
                    subject_template=batch.subject_template,
                    body_html_template=batch.body_html_template,
                    candidates=[candidate],
                )
            except ValidationError as exc:
                message = joining_validation_error_message(exc)
                self._mark_recipient_failed(
                    recipient=recipient,
                    error_code=BulkEmailErrorCode.MERGE_ERROR,
                    message=message,
                )
                log_bulk_email_event(
                    logging.ERROR,
                    "recipient_joining_date_invalid",
                    batch_id=batch_id,
                    recipient_id=recipient_id,
                    candidate_id=recipient.candidate_id,
                    error_code=BulkEmailErrorCode.MERGE_ERROR,
                    status=BulkEmailRecipientStatus.FAILED,
                )
                return

            coordinator = self._resolve_merge_coordinator(batch=batch, recipient=recipient)
            log_bulk_email_event(
                logging.INFO,
                "coordinator_resolved",
                batch_id=batch_id,
                recipient_id=recipient_id,
                candidate_id=recipient.candidate_id,
                coordinator_id=getattr(coordinator, "pk", None),
            )

            job = batch.job or resolve_job_for_bulk_email(
                user=self._user,
                candidate=candidate,
                job_id=None,
            )
            context = build_merge_context(candidate=candidate, job=job, coordinator=coordinator)

            subject = sanitize_email_subject(apply_merge_tags(batch.subject_template, context))
            body_html = apply_merge_tags(batch.body_html_template, context, escape_values=True)
            log_bulk_email_event(
                logging.INFO,
                "recipient_merged",
                batch_id=batch_id,
                recipient_id=recipient_id,
                candidate_id=recipient.candidate_id,
                subject_len=len(subject or ""),
                body_len=len(body_html or ""),
            )

            attachments, skip_reason = load_attachments_for_recipient(
                candidate=candidate,
                job=job,
                attachment_types=batch.attachment_types or [],
                batch=batch,
            )
            if skip_reason:
                if skip_reason == "ATTACHMENT_UNAVAILABLE":
                    error_code = BulkEmailErrorCode.ATTACHMENT_UNAVAILABLE
                    self._mark_recipient_failed(
                        recipient=recipient,
                        error_code=error_code,
                        message=user_message_for_code(error_code),
                    )
                    log_bulk_email_event(
                        logging.ERROR,
                        "recipient_attachment_unavailable",
                        batch_id=batch_id,
                        recipient_id=recipient_id,
                        candidate_id=recipient.candidate_id,
                        error_code=error_code,
                        status=BulkEmailRecipientStatus.FAILED,
                    )
                    return
                reason_map = {
                    "MISSING_RESUME": BulkEmailSkipReason.MISSING_RESUME,
                    "MISSING_JD": BulkEmailSkipReason.MISSING_JD,
                    "ATTACHMENT_TOO_LARGE": BulkEmailSkipReason.MISSING_RESUME,
                }
                error_code = error_code_for_attachment_skip(skip_reason)
                if skip_reason == "ATTACHMENT_TOO_LARGE":
                    error_code = BulkEmailErrorCode.ATTACHMENT_TOO_LARGE
                self._mark_recipient_skipped(
                    recipient=recipient,
                    skip_reason=reason_map.get(skip_reason, BulkEmailSkipReason.MISSING_EMAIL),
                    error_code=error_code,
                    error_message=user_message_for_code(error_code),
                )
                log_bulk_email_event(
                    logging.INFO,
                    "recipient_skipped",
                    batch_id=batch_id,
                    recipient_id=recipient_id,
                    candidate_id=recipient.candidate_id,
                    status=BulkEmailRecipientStatus.SKIPPED,
                    error_code=error_code,
                    skip_reason=skip_reason,
                )
                return

            log_bulk_email_event(
                logging.INFO,
                "attachments_loaded",
                batch_id=batch_id,
                recipient_id=recipient_id,
                candidate_id=recipient.candidate_id,
                attachment_count=len(attachments),
            )

            to_addresses = [recipient.resolved_to_email] if recipient.resolved_to_email else []
            cc_addresses = list(batch.cc_addresses or [])
            bcc_addresses = list(batch.bcc_addresses or [])
            if not to_addresses:
                self._mark_recipient_skipped(
                    recipient=recipient,
                    skip_reason=BulkEmailSkipReason.MISSING_EMAIL,
                    error_code=BulkEmailErrorCode.MISSING_EMAIL,
                    error_message=user_message_for_code(BulkEmailErrorCode.MISSING_EMAIL),
                )
                log_bulk_email_event(
                    logging.INFO,
                    "recipient_skipped",
                    batch_id=batch_id,
                    recipient_id=recipient_id,
                    candidate_id=recipient.candidate_id,
                    status=BulkEmailRecipientStatus.SKIPPED,
                    error_code=BulkEmailErrorCode.MISSING_EMAIL,
                    skip_reason=BulkEmailSkipReason.MISSING_EMAIL,
                )
                return

            latest_batch_status = (
                BulkEmailBatch.objects.filter(pk=batch.pk).values_list("status", flat=True).first()
            )
            if latest_batch_status == BulkEmailBatchStatus.CANCELLED:
                BulkEmailRecipient.objects.filter(
                    pk=recipient.pk,
                    email_log_id__isnull=True,
                ).update(
                    status=BulkEmailRecipientStatus.SKIPPED,
                    skip_reason="",
                    error_code="",
                    error_message="",
                )
                log_bulk_email_event(
                    logging.INFO,
                    "recipient_cancelled_before_send",
                    batch_id=batch_id,
                    recipient_id=recipient_id,
                    candidate_id=recipient.candidate_id,
                    status=BulkEmailRecipientStatus.SKIPPED,
                )
                return

            log_bulk_email_event(
                logging.INFO,
                "graph_send_started",
                batch_id=batch_id,
                recipient_id=recipient_id,
                candidate_id=candidate.pk,
                to_address=to_addresses[0],
                body_len=len(body_html or ""),
            )
            pending_email_log = self._create_pending_email_log(
                batch=batch,
                recipient=recipient,
                candidate=candidate,
                subject=subject,
                body_html=body_html,
                to_addresses=to_addresses,
                cc_addresses=cc_addresses,
                bcc_addresses=bcc_addresses,
                attachments=attachments,
            )
            recipient.email_log = pending_email_log
            recipient.save(update_fields=["email_log", "updated_at"])

            latest_batch_status = (
                BulkEmailBatch.objects.filter(pk=batch.pk).values_list("status", flat=True).first()
            )
            if latest_batch_status == BulkEmailBatchStatus.CANCELLED:
                self._cleanup_pending_email_log(recipient)
                recipient.status = BulkEmailRecipientStatus.SKIPPED
                recipient.skip_reason = ""
                recipient.error_code = ""
                recipient.error_message = ""
                recipient.save(
                    update_fields=["status", "skip_reason", "error_code", "error_message", "updated_at"]
                )
                log_bulk_email_event(
                    logging.INFO,
                    "recipient_cancelled_before_graph_send",
                    batch_id=batch_id,
                    recipient_id=recipient_id,
                    candidate_id=recipient.candidate_id,
                    status=BulkEmailRecipientStatus.SKIPPED,
                )
                return

            with bulk_email_timer(
                "graph_send",
                batch_id=batch_id,
                recipient_id=recipient_id,
                candidate_id=candidate.pk,
            ):
                email_log = self.sender.send_new_to_candidate(
                    candidate=candidate,
                    subject=subject,
                    body_html=body_html,
                    to_addresses=to_addresses,
                    cc_addresses=cc_addresses or None,
                    bcc_addresses=bcc_addresses or None,
                    attachments=attachments or None,
                    existing_email_log=pending_email_log,
                )
            if email_log.pk != pending_email_log.pk:
                pending_email_log.delete()
            graph_request_id = (email_log.metadata or {}).get("bulk_email_graph_request_id")
            log_bulk_email_event(
                logging.INFO,
                "recipient_sent",
                batch_id=batch_id,
                recipient_id=recipient_id,
                candidate_id=candidate.pk,
                status=BulkEmailRecipientStatus.SENT,
                graph_request_id=graph_request_id,
            )

            recipient.status = BulkEmailRecipientStatus.SENT
            recipient.sent_at = timezone.now()
            recipient.email_log = email_log
            recipient.error_code = ""
            recipient.error_message = ""
            recipient.save(
                update_fields=[
                    "status",
                    "sent_at",
                    "email_log",
                    "error_code",
                    "error_message",
                    "updated_at",
                ]
            )

        except OutlookGraphAPIError as exc:
            self._cleanup_pending_email_log(recipient)
            error_code, user_message = classify_exception(exc)
            self._mark_recipient_failed(
                recipient=recipient,
                error_code=error_code,
                message=user_message,
            )
            log_bulk_email_event(
                logging.ERROR,
                "recipient_graph_error",
                batch_id=batch_id,
                recipient_id=recipient_id,
                candidate_id=recipient.candidate_id,
                error_code=error_code,
                status=BulkEmailRecipientStatus.FAILED,
            )
        except Exception as exc:
            if self._has_accepted_email_log(recipient):
                log_bulk_email_event(
                    logging.ERROR,
                    "recipient_finalize_failed_after_accept",
                    batch_id=batch_id,
                    recipient_id=recipient_id,
                    candidate_id=recipient.candidate_id,
                    status=BulkEmailRecipientStatus.SENDING,
                )
                logger.exception(
                    "Recipient %s batch %s: send accepted but finalization failed; awaiting recovery",
                    recipient_id,
                    batch_id,
                )
                return
            self._cleanup_pending_email_log(recipient)
            error_code, user_message = classify_exception(exc)
            self._mark_recipient_failed(
                recipient=recipient,
                error_code=error_code,
                message=user_message,
            )
            log_bulk_email_event(
                logging.ERROR,
                "recipient_processing_failed",
                batch_id=batch_id,
                recipient_id=recipient_id,
                candidate_id=recipient.candidate_id,
                error_code=error_code,
                status=BulkEmailRecipientStatus.FAILED,
            )
