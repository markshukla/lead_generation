"""
Bulk email batch creation and status refresh.
"""

from __future__ import annotations

from django.conf import settings
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import IntegrityError, transaction
from django.db.models import Count, Q
from django.utils import timezone

from apps.authentication.models import User
from apps.candidates import selectors as candidate_selectors
from apps.candidates.models import Candidate
from apps.jobs import selectors as job_selectors
from apps.email_sync.choices import (
    BulkEmailBatchStatus,
    BulkEmailErrorCode,
    BulkEmailMergeMode,
    BulkEmailRecipientStatus,
    BulkEmailSkipReason,
)
from apps.email_sync.constants import BULK_EMAIL_MAX_RECIPIENTS, BULK_EMAIL_SUPPORTED_ATTACHMENT_TYPES, BULK_EMAIL_STALE_SENDING_SECONDS
from apps.email_sync.models import BulkEmailBatch, BulkEmailRecipient
from apps.email_sync.services.bulk_email_attachment_service import (
    load_jd_attachment,
    load_resume_attachment,
)
from apps.email_sync.services.bulk_email_html_service import sanitize_email_html
from apps.email_sync.services.bulk_email_error_service import (
    error_code_for_skip_reason,
    user_message_for_code,
    user_message_for_skip_reason,
)
from apps.email_sync.services.bulk_email_merge_service import find_unknown_merge_tags
from apps.email_sync.services.bulk_email_custom_attachment_service import (
    BulkEmailCustomAttachmentService,
    cleanup_batch_custom_attachments,
)
from apps.email_sync.services.bulk_email_address_list_service import (
    get_max_bcc_recipients,
    get_max_cc_recipients,
    normalize_bulk_email_address_list,
)
from apps.email_sync.services.bulk_email_joining_validation import (
    validate_bulk_email_joining_requirements,
)
from apps.email_sync.services.bulk_email_coordinator_service import (
    get_allowed_coordinator_ids,
    validate_merge_coordinator,
)
from apps.email_sync.services.bulk_email_security_service import sanitize_email_subject
from apps.email_sync.utils.email_identity import normalize_email

STALE_SENDING_RECOVERY_MESSAGE = user_message_for_code(BulkEmailErrorCode.UNKNOWN_ERROR)
STALE_SENDING_UNCONFIRMED_MESSAGE = (
    "Delivery could not be confirmed for this email. Please review before retrying."
)
ATTACHMENT_SET_TOO_LARGE_MESSAGE = (
    "The selected attachment set exceeds the configured size limit for at least one recipient."
)


def _validate_email_address(raw: str | None) -> bool:
    norm = normalize_email(raw or "") or (raw or "").strip()
    return bool(norm and "@" in norm and "." in norm.split("@")[-1])


def _batch_has_retryable_failures(*, batch_id: int) -> bool:
    return BulkEmailRecipient.objects.filter(
        batch_id=batch_id,
        status=BulkEmailRecipientStatus.FAILED,
        email_log_id__isnull=True,
    ).exists()


class BulkEmailBatchService:
    @staticmethod
    def _validate_total_attachment_size_before_create(
        *,
        candidates: list[Candidate],
        job,
        attachment_types: list[str],
        custom_attachment_ids: list[int] | None,
        user: User,
    ) -> None:
        normalized = {str(item).strip().lower() for item in attachment_types or []}
        if not normalized and not custom_attachment_ids:
            return

        static_total_bytes = 0
        if "jd" in normalized and job is not None:
            jd_attachment, jd_error = load_jd_attachment(job)
            if jd_error == "ATTACHMENT_TOO_LARGE":
                raise ValidationError(ATTACHMENT_SET_TOO_LARGE_MESSAGE)
            if jd_attachment is not None:
                static_total_bytes += len(jd_attachment.content_bytes)

        pending_custom = BulkEmailCustomAttachmentService.get_pending_attachments(
            user=user,
            attachment_ids=custom_attachment_ids or [],
        )
        static_total_bytes += sum(int(row.size_bytes or 0) for row in pending_custom)

        max_total_bytes = int(getattr(settings, "EMAIL_ATTACHMENT_MAX_TOTAL_SIZE_MB", 25)) * 1024 * 1024
        if static_total_bytes > max_total_bytes:
            raise ValidationError(ATTACHMENT_SET_TOO_LARGE_MESSAGE)

        if "resume" not in normalized:
            return

        for candidate in candidates:
            resume_attachment, resume_error = load_resume_attachment(candidate)
            if resume_error == "ATTACHMENT_TOO_LARGE":
                raise ValidationError(ATTACHMENT_SET_TOO_LARGE_MESSAGE)
            if resume_attachment is None:
                continue
            if static_total_bytes + len(resume_attachment.content_bytes) > max_total_bytes:
                raise ValidationError(ATTACHMENT_SET_TOO_LARGE_MESSAGE)

    @staticmethod
    def get_existing_batch(*, user: User, request_key: str) -> BulkEmailBatch | None:
        return (
            BulkEmailBatch.objects.filter(created_by=user, request_key=request_key)
            .order_by("-created_at")
            .first()
        )

    @classmethod
    def create_batch(
        cls,
        *,
        user: User,
        subject: str,
        body_html: str,
        merge_mode: str,
        merge_coordinator_id: int | None,
        attachment_types: list[str],
        request_key: str,
        recipients: list[dict],
        job_id: int | None = None,
        custom_attachment_ids: list[int] | None = None,
        cc_addresses: list[str] | None = None,
        bcc_addresses: list[str] | None = None,
        company_id_header: str | None = None,
    ) -> BulkEmailBatch:
        existing = cls.get_existing_batch(user=user, request_key=request_key)
        if existing:
            return existing

        subject = sanitize_email_subject(subject or "")
        body_html = sanitize_email_html(body_html or "")
        if not recipients:
            raise ValidationError("At least one recipient is required.")
        if len(recipients) > BULK_EMAIL_MAX_RECIPIENTS:
            raise ValidationError(f"Maximum {BULK_EMAIL_MAX_RECIPIENTS} recipients per batch.")
        if not subject:
            raise ValidationError("Subject is required.")
        if not body_html.strip():
            raise ValidationError("Message body is required.")

        normalized_cc = normalize_bulk_email_address_list(
            cc_addresses,
            field_name="cc_addresses",
            max_count=get_max_cc_recipients(),
        )
        normalized_bcc = normalize_bulk_email_address_list(
            bcc_addresses,
            field_name="bcc_addresses",
            max_count=get_max_bcc_recipients(),
        )

        unknown_tags = find_unknown_merge_tags(subject) | find_unknown_merge_tags(body_html)
        if unknown_tags:
            tags = ", ".join(sorted(f"{{{{{tag}}}}}" for tag in unknown_tags))
            raise ValidationError(f"Unsupported merge tag(s): {tags}.")

        normalized_attachments = [
            item.strip().lower()
            for item in attachment_types
            if item and item.strip().lower() in BULK_EMAIL_SUPPORTED_ATTACHMENT_TYPES
        ]

        job = None
        if job_id is not None:
            job = (
                job_selectors.get_job_queryset_for_user(
                    user=user,
                    company_id=company_id_header,
                )
                .filter(pk=job_id)
                .first()
            )
            if job is None:
                raise ValidationError("job_id is invalid.")

        if "jd" in normalized_attachments:
            if job is None:
                raise ValidationError("job_id is required when attaching JD.")
            _jd_attachment, jd_error = load_jd_attachment(job)
            if jd_error == "ATTACHMENT_TOO_LARGE":
                raise ValidationError("JD attachment exceeds the configured size limit.")
            if jd_error:
                raise ValidationError("JD file is not available for this job.")

        candidate_ids = [int(row["candidate_id"]) for row in recipients]
        if len(candidate_ids) != len(set(candidate_ids)):
            raise ValidationError("Duplicate candidate_id values are not allowed in one batch.")
        visible = list(
            candidate_selectors.apply_user_visibility(
                Candidate.objects.all(),
                user,
                company_id=company_id_header,
            )
            .filter(pk__in=candidate_ids)
            .only("id", "primary_email", "full_name", "expected_joining")
        )
        visible_by_id = {row.pk: row for row in visible}
        if len(visible_by_id) != len(set(candidate_ids)):
            raise PermissionDenied("One or more selected candidates are not available.")

        validate_bulk_email_joining_requirements(
            subject_template=subject,
            body_html_template=body_html,
            candidates=visible,
        )

        if merge_mode == BulkEmailMergeMode.SELECTED_COORDINATOR:
            if not merge_coordinator_id:
                raise ValidationError("merge_coordinator_id is required for selected_coordinator mode.")
            merge_coordinator = validate_merge_coordinator(
                user=user,
                merge_coordinator_id=merge_coordinator_id,
                company_id_header=company_id_header,
            )
        elif merge_mode == BulkEmailMergeMode.PER_CANDIDATE:
            if merge_coordinator_id is not None:
                raise ValidationError("merge_coordinator_id must be null for per_candidate mode.")
            merge_coordinator = None
        else:
            raise ValidationError("Unsupported merge_mode value.")

        mailbox = (getattr(settings, "OUTLOOK_MAILBOX", "") or "").strip()
        seen_emails: set[str] = set()
        coordinator_ids = {
            int(row["coordinator_id"])
            for row in recipients
            if row.get("coordinator_id")
        }
        allowed_coordinator_ids = get_allowed_coordinator_ids(
            user=user,
            company_id_header=company_id_header,
        )
        unauthorized_coordinator_ids = sorted(coordinator_ids - allowed_coordinator_ids)
        if unauthorized_coordinator_ids:
            raise ValidationError("One or more coordinator_id values are invalid.")
        coordinators_by_id = {
            row.pk: row
            for row in User.objects.filter(pk__in=coordinator_ids)
        }
        invalid_coordinator_ids = sorted(coordinator_ids - set(coordinators_by_id))
        if invalid_coordinator_ids:
            raise ValidationError("One or more coordinator_id values are invalid.")

        cls._validate_total_attachment_size_before_create(
            candidates=visible,
            job=job,
            attachment_types=normalized_attachments,
            custom_attachment_ids=custom_attachment_ids,
            user=user,
        )

        try:
            with transaction.atomic():
                batch = BulkEmailBatch.objects.create(
                    created_by=user,
                    job=job,
                    subject_template=subject,
                    body_html_template=body_html,
                    merge_mode=merge_mode,
                    merge_coordinator=merge_coordinator,
                    attachment_types=normalized_attachments,
                    cc_addresses=normalized_cc,
                    bcc_addresses=normalized_bcc,
                    status=BulkEmailBatchStatus.QUEUED,
                    request_key=request_key,
                    total_count=len(recipients),
                )

                recipient_rows: list[BulkEmailRecipient] = []
                for row in recipients:
                    candidate = visible_by_id[int(row["candidate_id"])]
                    coordinator_id = row.get("coordinator_id")
                    coordinator = coordinators_by_id.get(int(coordinator_id)) if coordinator_id else None

                    email = (candidate.primary_email or "").strip()
                    status = BulkEmailRecipientStatus.QUEUED
                    skip_reason = ""
                    error_code = ""
                    error_message = ""
                    if not email:
                        status = BulkEmailRecipientStatus.SKIPPED
                        skip_reason = BulkEmailSkipReason.MISSING_EMAIL
                        error_code = error_code_for_skip_reason(skip_reason)
                        error_message = user_message_for_skip_reason(skip_reason)
                    elif not _validate_email_address(email):
                        status = BulkEmailRecipientStatus.SKIPPED
                        skip_reason = BulkEmailSkipReason.INVALID_EMAIL
                        error_code = error_code_for_skip_reason(skip_reason)
                        error_message = user_message_for_skip_reason(skip_reason)
                    else:
                        key = email.lower()
                        if key in seen_emails:
                            status = BulkEmailRecipientStatus.SKIPPED
                            skip_reason = BulkEmailSkipReason.DUPLICATE_IN_BATCH
                            error_code = error_code_for_skip_reason(skip_reason)
                            error_message = user_message_for_skip_reason(skip_reason)
                        else:
                            seen_emails.add(key)

                    recipient_rows.append(
                        BulkEmailRecipient(
                            batch=batch,
                            candidate=candidate,
                            coordinator=coordinator,
                            resolved_to_email=email,
                            resolved_from_mailbox=mailbox,
                            status=status,
                            skip_reason=skip_reason,
                            error_code=error_code,
                            error_message=error_message,
                        )
                    )
                BulkEmailRecipient.objects.bulk_create(recipient_rows)
                if custom_attachment_ids:
                    BulkEmailCustomAttachmentService.link_attachments_to_batch(
                        user=user,
                        batch=batch,
                        attachment_ids=custom_attachment_ids,
                        attachment_types=normalized_attachments,
                    )
                cls.refresh_counts(batch_id=batch.pk)
        except IntegrityError:
            existing = cls.get_existing_batch(user=user, request_key=request_key)
            if existing is not None:
                return existing
            raise ValidationError("Unable to create bulk email batch at this time.")

        return BulkEmailBatch.objects.get(pk=batch.pk)

    @staticmethod
    def recover_stale_sending_recipients(
        *,
        batch_id: int | None = None,
        older_than_seconds: int | None = None,
        force: bool = False,
    ) -> int:
        """
        Mark orphaned ``sending`` rows as FAILED when no EmailLog was created.

        Returns the number of rows recovered.
        """
        cutoff = None
        if not force:
            default_seconds = getattr(
                settings,
                "BULK_EMAIL_STALE_SENDING_SECONDS",
                BULK_EMAIL_STALE_SENDING_SECONDS,
            )
            seconds = default_seconds if older_than_seconds is None else older_than_seconds
            cutoff = timezone.now() - timezone.timedelta(seconds=seconds)

        qs = BulkEmailRecipient.objects.filter(
            status=BulkEmailRecipientStatus.SENDING,
            sent_at__isnull=True,
        )
        if batch_id is not None:
            qs = qs.filter(batch_id=batch_id)
        if cutoff is not None:
            qs = qs.filter(updated_at__lte=cutoff)

        batch_ids: set[int] = set()
        recovered = 0
        for row in qs.select_related("email_log"):
            batch_ids.add(row.batch_id)
            dispatch_state = ((row.email_log.metadata or {}).get("bulk_email_dispatch_state", "")) if row.email_log_id else ""
            if dispatch_state == "accepted":
                row.status = BulkEmailRecipientStatus.SENT
                row.sent_at = row.email_log.sent_at or timezone.now()
                row.error_code = ""
                row.error_message = ""
                row.save(
                    update_fields=["status", "sent_at", "error_code", "error_message", "updated_at"]
                )
                recovered += 1
                continue

            row.status = BulkEmailRecipientStatus.FAILED
            row.error_code = BulkEmailErrorCode.UNKNOWN_ERROR
            row.error_message = (
                STALE_SENDING_UNCONFIRMED_MESSAGE
                if row.email_log_id
                else STALE_SENDING_RECOVERY_MESSAGE
            )
            row.save(
                update_fields=["status", "error_code", "error_message", "updated_at"]
            )
            recovered += 1
        for bid in batch_ids:
            BulkEmailBatchService.refresh_counts(batch_id=bid)
        return recovered

    @staticmethod
    def retry_failed_recipients(*, batch: BulkEmailBatch, user: User) -> BulkEmailBatch:
        if batch.created_by_id != user.pk:
            raise PermissionDenied("You do not have access to this batch.")
        if batch.status == BulkEmailBatchStatus.CANCELLED:
            raise ValidationError("Cannot retry a cancelled batch.")

        failed_qs = BulkEmailRecipient.objects.filter(
            batch=batch,
            status=BulkEmailRecipientStatus.FAILED,
            email_log_id__isnull=True,
        )
        if not failed_qs.exists():
            raise ValidationError("No retryable failed recipients were found for this batch.")

        failed_candidate_ids = list(failed_qs.values_list("candidate_id", flat=True))
        retry_candidates = list(
            Candidate.objects.filter(pk__in=failed_candidate_ids).only(
                "id",
                "full_name",
                "expected_joining",
            )
        )
        validate_bulk_email_joining_requirements(
            subject_template=batch.subject_template,
            body_html_template=batch.body_html_template,
            candidates=retry_candidates,
        )

        failed_qs.update(
            status=BulkEmailRecipientStatus.QUEUED,
            error_code="",
            error_message="",
            sent_at=None,
            email_log=None,
        )
        batch.status = BulkEmailBatchStatus.PROCESSING
        batch.finished_at = None
        batch.save(update_fields=["status", "finished_at", "updated_at"])
        BulkEmailBatchService.refresh_counts(batch_id=batch.pk)
        return BulkEmailBatch.objects.get(pk=batch.pk)

    @staticmethod
    def cancel_batch(*, batch: BulkEmailBatch, user: User) -> BulkEmailBatch:
        if batch.created_by_id != user.pk:
            raise PermissionDenied("You do not have access to this batch.")
        if batch.status in {
            BulkEmailBatchStatus.COMPLETED,
            BulkEmailBatchStatus.PARTIAL,
            BulkEmailBatchStatus.FAILED,
            BulkEmailBatchStatus.CANCELLED,
        }:
            return batch
        batch.status = BulkEmailBatchStatus.CANCELLED
        batch.finished_at = timezone.now()
        batch.save(update_fields=["status", "finished_at", "updated_at"])
        BulkEmailRecipient.objects.filter(
            batch=batch,
            status__in=[BulkEmailRecipientStatus.QUEUED, BulkEmailRecipientStatus.SENDING],
            email_log_id__isnull=True,
        ).update(
            status=BulkEmailRecipientStatus.SKIPPED,
            skip_reason="",
            error_code="",
            error_message="",
        )
        BulkEmailBatchService.refresh_counts(batch_id=batch.pk)
        return BulkEmailBatch.objects.get(pk=batch.pk)

    @staticmethod
    def refresh_counts(*, batch_id: int) -> None:
        batch = BulkEmailBatch.objects.get(pk=batch_id)
        rows = BulkEmailRecipient.objects.filter(batch_id=batch_id)
        counts = rows.aggregate(
            total=Count("id"),
            sent=Count("id", filter=Q(status=BulkEmailRecipientStatus.SENT)),
            failed=Count("id", filter=Q(status=BulkEmailRecipientStatus.FAILED)),
            skipped=Count("id", filter=Q(status=BulkEmailRecipientStatus.SKIPPED)),
            active=Count(
                "id",
                filter=Q(status__in=[BulkEmailRecipientStatus.QUEUED, BulkEmailRecipientStatus.SENDING]),
            ),
        )
        sent = counts["sent"] or 0
        failed = counts["failed"] or 0
        skipped = counts["skipped"] or 0
        total = counts["total"] or 0
        active = counts["active"] or 0
        all_terminal = total > 0 and active == 0
        retryable_failures = _batch_has_retryable_failures(batch_id=batch_id)

        if batch.status == BulkEmailBatchStatus.CANCELLED:
            if batch.finished_at is None:
                batch.finished_at = timezone.now()
            cleanup_batch_custom_attachments(batch_id=batch.pk)
        elif active > 0:
            if batch.status in {BulkEmailBatchStatus.QUEUED, BulkEmailBatchStatus.PROCESSING}:
                batch.status = BulkEmailBatchStatus.PROCESSING
            if batch.started_at is None:
                batch.started_at = timezone.now()
            batch.finished_at = None
        elif all_terminal:
            if sent > 0 and (failed > 0 or skipped > 0):
                batch.status = BulkEmailBatchStatus.PARTIAL
            elif failed > 0 and sent == 0:
                batch.status = BulkEmailBatchStatus.FAILED
            else:
                batch.status = BulkEmailBatchStatus.COMPLETED
            if batch.finished_at is None:
                batch.finished_at = timezone.now()
            if not retryable_failures:
                cleanup_batch_custom_attachments(batch_id=batch.pk)

        batch.total_count = total
        batch.sent_count = sent
        batch.failed_count = failed
        batch.skipped_count = skipped
        batch.save(
            update_fields=[
                "status",
                "total_count",
                "sent_count",
                "failed_count",
                "skipped_count",
                "started_at",
                "finished_at",
                "updated_at",
            ]
        )
