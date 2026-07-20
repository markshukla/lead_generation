"""
Bulk email API views — config, send, batch status, cancel.
"""

from __future__ import annotations

import logging
import threading

from django.conf import settings
from django.core.exceptions import PermissionDenied, ValidationError
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.email_sync import selectors as email_selectors
from apps.email_sync.config import EmailProviderFactory, email_not_configured_response
from apps.email_sync.constants import BULK_EMAIL_SUPPORTED_ATTACHMENT_TYPES
from apps.email_sync.serializers.bulk_email_serializers import (
    BulkEmailAttachmentOptionSerializer,
    BulkEmailBatchDetailSerializer,
    BulkEmailConfigSerializer,
    BulkEmailCustomAttachmentSerializer,
    BulkEmailPreviewResponseSerializer,
    BulkEmailPreviewSerializer,
    BulkEmailRecipientRowSerializer,
    BulkEmailSendSerializer,
    BulkEmailTemplateSerializer,
)
from apps.email_sync.services.bulk_email_batch_service import BulkEmailBatchService
from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor
from apps.email_sync.services.bulk_email_custom_attachment_service import BulkEmailCustomAttachmentService
from apps.email_sync.services.bulk_email_upload_config import get_bulk_email_upload_config
from apps.email_sync.services.bulk_email_template_service import (
    get_bulk_email_attachment_options,
    get_bulk_email_template_payload,
    render_bulk_email_preview,
)
from apps.email_sync.choices import BulkEmailMergeMode
from apps.email_sync.services.bulk_email_coordinator_service import (
    get_bulk_email_coordinators,
    resolve_default_coordinator_id,
    resolve_per_candidate_coordinator,
    serialize_bulk_email_coordinator,
    validate_merge_coordinator,
)
from apps.email_sync.services.bulk_email_address_list_service import (
    get_max_bcc_recipients,
    get_max_cc_recipients,
)
from apps.email_sync.throttles import BulkEmailPreviewThrottle, BulkEmailSendThrottle
from apps.jobs import selectors as job_selectors
from apps.candidates import selectors as candidate_selectors
from apps.candidates.models import Candidate

logger = logging.getLogger(__name__)
_ACTIVE_BATCHES: set[int] = set()
_ACTIVE_BATCHES_LOCK = threading.Lock()


def _parse_existing_attachment_ids(raw_value) -> list[int]:
    if raw_value is None or raw_value == []:
        return []
    if raw_value == "":
        raise ValidationError("existing_attachment_ids contains an invalid value.")

    if isinstance(raw_value, str):
        parts = [item.strip() for item in raw_value.split(",")]
    elif isinstance(raw_value, (list, tuple)):
        parts = list(raw_value)
    else:
        raise ValidationError("existing_attachment_ids must be a list of integers.")

    parsed: list[int] = []
    seen: set[int] = set()
    for item in parts:
        if item in (None, ""):
            raise ValidationError("existing_attachment_ids contains an invalid value.")
        try:
            attachment_id = int(str(item).strip())
        except (TypeError, ValueError) as exc:
            raise ValidationError("existing_attachment_ids must contain only integers.") from exc
        if attachment_id <= 0:
            raise ValidationError("existing_attachment_ids must contain only positive integers.")
        if attachment_id in seen:
            raise ValidationError("Duplicate existing_attachment_ids are not allowed.")
        seen.add(attachment_id)
        parsed.append(attachment_id)
    return parsed


def _kickoff_batch_processing(*, batch_id: int, user_id: int) -> None:
    with _ACTIVE_BATCHES_LOCK:
        if batch_id in _ACTIVE_BATCHES:
            logger.info("Background worker already active for bulk email batch %s", batch_id)
            return
        _ACTIVE_BATCHES.add(batch_id)

    def _run() -> None:
        try:
            from django.db import close_old_connections

            close_old_connections()
            from apps.authentication.models import User

            user = User.objects.filter(pk=user_id).first()
            logger.info("Background worker starting for bulk email batch %s", batch_id)
            processor = BulkEmailBatchProcessor(user=user)
            processed = processor.process(
                batch_id=batch_id,
                limit=getattr(settings, "BULK_EMAIL_MAX_RECIPIENTS", 200),
            )
            logger.info(
                "Background worker finished for bulk email batch %s (processed=%s)",
                batch_id,
                processed,
            )
        except Exception:
            logger.exception("Background bulk email processing failed for batch %s", batch_id)
        finally:
            with _ACTIVE_BATCHES_LOCK:
                _ACTIVE_BATCHES.discard(batch_id)
            from django.db import close_old_connections

            close_old_connections()

    thread = threading.Thread(target=_run, daemon=True, name=f"bulk-email-batch-{batch_id}")
    thread.start()
    logger.info("Background worker thread started for bulk email batch %s", batch_id)


def _serialize_batch_detail(batch) -> dict:
    recipients = list(email_selectors.list_bulk_email_recipients(batch_id=batch.pk))
    payload = BulkEmailBatchDetailSerializer(batch).data
    payload["recipients"] = BulkEmailRecipientRowSerializer(recipients, many=True).data
    payload["custom_attachments"] = BulkEmailCustomAttachmentService.list_batch_attachments(batch=batch)
    return payload


class BulkEmailConfigAPIView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Emails"], responses={200: BulkEmailConfigSerializer})
    def get(self, request):
        sender_email = (getattr(settings, "OUTLOOK_MAILBOX", "") or "").strip()
        company_id_header = request.headers.get("X-Company-Id")
        coordinators = get_bulk_email_coordinators(
            user=request.user,
            company_id_header=company_id_header,
        )
        payload = {
            "sender_label": "Shared Recruitment Mailbox",
            "sender_email": sender_email,
            "email_configured": EmailProviderFactory.is_available(),
            "supported_attachment_types": list(BULK_EMAIL_SUPPORTED_ATTACHMENT_TYPES),
            "attachment_options": get_bulk_email_attachment_options(),
            "templates": get_bulk_email_template_payload(),
            "upload_config": get_bulk_email_upload_config(),
            "coordinators": [
                serialize_bulk_email_coordinator(coordinator) for coordinator in coordinators
            ],
            "default_coordinator_id": resolve_default_coordinator_id(
                coordinators=coordinators,
                user=request.user,
            ),
            "default_mode": BulkEmailMergeMode.PER_CANDIDATE,
            "max_cc_recipients": get_max_cc_recipients(),
            "max_bcc_recipients": get_max_bcc_recipients(),
        }
        serializer = BulkEmailConfigSerializer(payload)
        return Response({"success": True, "data": serializer.data})


class BulkEmailSendAPIView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [BulkEmailSendThrottle]

    @extend_schema(tags=["Emails"], request=BulkEmailSendSerializer)
    def post(self, request):
        if not EmailProviderFactory.is_available():
            return email_not_configured_response(missing_settings=EmailProviderFactory.missing_settings())

        serializer = BulkEmailSendSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            batch = BulkEmailBatchService.create_batch(
                user=request.user,
                subject=data["subject"],
                body_html=data["body_html"],
                merge_mode=data["merge_mode"],
                merge_coordinator_id=data.get("merge_coordinator_id"),
                attachment_types=data.get("attachment_types") or [],
                request_key=data["request_key"],
                recipients=data["recipients"],
                job_id=data.get("job_id"),
                custom_attachment_ids=data.get("custom_attachment_ids") or [],
                cc_addresses=data.get("cc_addresses") or [],
                bcc_addresses=data.get("bcc_addresses") or [],
                company_id_header=request.headers.get("X-Company-Id"),
            )
        except PermissionDenied as exc:
            return Response(
                {"success": False, "error": {"code": "FORBIDDEN", "message": str(exc)}},
                status=status.HTTP_403_FORBIDDEN,
            )
        except ValidationError as exc:
            message = exc.message_dict if getattr(exc, "message_dict", None) else (
                exc.messages[0] if getattr(exc, "messages", None) else str(exc)
            )
            return Response(
                {"success": False, "error": {"code": "VALIDATION_ERROR", "message": message}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        batch = email_selectors.get_bulk_email_batch_for_user(batch_id=batch.pk, user=request.user)
        _kickoff_batch_processing(batch_id=batch.pk, user_id=request.user.pk)
        payload = _serialize_batch_detail(batch)
        return Response(
            {"success": True, "data": {"batch_id": batch.pk, **payload}},
            status=status.HTTP_201_CREATED,
        )


class BulkEmailPreviewAPIView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [BulkEmailPreviewThrottle]

    @extend_schema(
        tags=["Emails"],
        request=BulkEmailPreviewSerializer,
        responses={200: BulkEmailPreviewResponseSerializer},
    )
    def post(self, request):
        serializer = BulkEmailPreviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        candidate = (
            candidate_selectors.apply_user_visibility(Candidate.objects.all(), request.user)
            .filter(pk=data["candidate_id"])
            .first()
        )
        if candidate is None:
            return Response(
                {"success": False, "error": {"code": "FORBIDDEN", "message": "Candidate not available."}},
                status=status.HTTP_403_FORBIDDEN,
            )

        job = None
        job_id = data.get("job_id")
        if job_id is not None:
            job = job_selectors.get_job_queryset_for_user(user=request.user).filter(pk=job_id).first()
            if job is None:
                return Response(
                    {"success": False, "error": {"code": "VALIDATION_ERROR", "message": "job_id is invalid."}},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        coordinator = None
        if data["merge_mode"] == BulkEmailMergeMode.SELECTED_COORDINATOR:
            try:
                coordinator = validate_merge_coordinator(
                    user=request.user,
                    merge_coordinator_id=data["merge_coordinator_id"],
                    company_id_header=request.headers.get("X-Company-Id"),
                )
            except ValidationError as exc:
                message = exc.messages[0] if getattr(exc, "messages", None) else str(exc)
                return Response(
                    {
                        "success": False,
                        "error": {"code": "VALIDATION_ERROR", "message": message},
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            try:
                coordinator = resolve_per_candidate_coordinator(
                    candidate_id=candidate.pk,
                    coordinator_id=data.get("coordinator_id"),
                    job_id=job_id,
                    user=request.user,
                    company_id_header=request.headers.get("X-Company-Id"),
                )
            except ValidationError as exc:
                message = exc.messages[0] if getattr(exc, "messages", None) else str(exc)
                return Response(
                    {
                        "success": False,
                        "error": {"code": "VALIDATION_ERROR", "message": message},
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        preview = render_bulk_email_preview(
            subject=data["subject"],
            body_html=data["body_html"],
            candidate=candidate,
            job=job,
            coordinator=coordinator,
        )
        payload = {
            **preview,
            "sender_email": (getattr(settings, "OUTLOOK_MAILBOX", "") or "").strip(),
            "recipient_email": (candidate.primary_email or "").strip(),
            "cc_addresses": data.get("cc_addresses") or [],
            "bcc_addresses": data.get("bcc_addresses") or [],
        }
        response_serializer = BulkEmailPreviewResponseSerializer(payload)
        return Response({"success": True, "data": response_serializer.data})


class BulkEmailBatchDetailAPIView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=["Emails"], responses={200: BulkEmailBatchDetailSerializer})
    def get(self, request, batch_id: int):
        batch = email_selectors.get_bulk_email_batch_for_user(batch_id=batch_id, user=request.user)
        if batch is None:
            return Response(
                {"success": False, "error": {"code": "NOT_FOUND", "message": "Batch not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response({"success": True, "data": _serialize_batch_detail(batch)})


class BulkEmailBatchCancelAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, batch_id: int):
        batch = email_selectors.get_bulk_email_batch_for_user(batch_id=batch_id, user=request.user)
        if batch is None:
            return Response(
                {"success": False, "error": {"code": "NOT_FOUND", "message": "Batch not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )
        try:
            batch = BulkEmailBatchService.cancel_batch(batch=batch, user=request.user)
        except PermissionDenied as exc:
            return Response(
                {"success": False, "error": {"code": "FORBIDDEN", "message": str(exc)}},
                status=status.HTTP_403_FORBIDDEN,
            )
        return Response({"success": True, "data": _serialize_batch_detail(batch)})


class BulkEmailBatchRetryAPIView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [BulkEmailSendThrottle]

    def post(self, request, batch_id: int):
        if not EmailProviderFactory.is_available():
            return email_not_configured_response(missing_settings=EmailProviderFactory.missing_settings())

        batch = email_selectors.get_bulk_email_batch_for_user(batch_id=batch_id, user=request.user)
        if batch is None:
            return Response(
                {"success": False, "error": {"code": "NOT_FOUND", "message": "Batch not found."}},
                status=status.HTTP_404_NOT_FOUND,
            )
        try:
            batch = BulkEmailBatchService.retry_failed_recipients(batch=batch, user=request.user)
        except PermissionDenied as exc:
            return Response(
                {"success": False, "error": {"code": "FORBIDDEN", "message": str(exc)}},
                status=status.HTTP_403_FORBIDDEN,
            )
        except ValidationError as exc:
            message = exc.message_dict if getattr(exc, "message_dict", None) else (
                exc.messages[0] if getattr(exc, "messages", None) else str(exc)
            )
            return Response(
                {"success": False, "error": {"code": "VALIDATION_ERROR", "message": message}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        _kickoff_batch_processing(batch_id=batch.pk, user_id=request.user.pk)
        return Response({"success": True, "data": _serialize_batch_detail(batch)})


class BulkEmailAttachmentUploadAPIView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [BulkEmailSendThrottle]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        uploaded = request.FILES.get("file")
        if uploaded is None:
            return Response(
                {"success": False, "error": {"code": "VALIDATION_ERROR", "message": "File is required."}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        existing_values = (
            request.data.getlist("existing_attachment_ids")
            if hasattr(request.data, "getlist")
            else []
        )
        existing_raw = existing_values if len(existing_values) > 1 else request.data.get("existing_attachment_ids")
        existing_filenames: list[str] = []
        existing_total_bytes = 0
        if "existing_attachment_ids" in request.data:
            from apps.email_sync.models import BulkEmailCustomAttachment

            try:
                attachment_ids = _parse_existing_attachment_ids(existing_raw)
            except ValidationError as exc:
                message = exc.messages[0] if getattr(exc, "messages", None) else str(exc)
                return Response(
                    {"success": False, "error": {"code": "VALIDATION_ERROR", "message": message}},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            pending = BulkEmailCustomAttachment.objects.filter(
                pk__in=attachment_ids,
                uploaded_by=request.user,
                batch_id__isnull=True,
            )
            if pending.count() != len(attachment_ids):
                return Response(
                    {
                        "success": False,
                        "error": {
                            "code": "VALIDATION_ERROR",
                            "message": "One or more existing_attachment_ids are invalid.",
                        },
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            existing_filenames = [row.original_filename for row in pending]
            existing_total_bytes = sum(row.size_bytes for row in pending)

        try:
            row = BulkEmailCustomAttachmentService.upload(
                user=request.user,
                uploaded_file=uploaded,
                existing_filenames=existing_filenames,
                existing_total_bytes=existing_total_bytes,
            )
        except ValidationError as exc:
            message = exc.messages[0] if getattr(exc, "messages", None) else str(exc)
            logger.warning(
                "Bulk email custom attachment upload rejected for user=%s: %s",
                request.user.pk,
                message,
            )
            return Response(
                {"success": False, "error": {"code": "VALIDATION_ERROR", "message": message}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        payload = BulkEmailCustomAttachmentService.serialize_attachment(row)
        serializer = BulkEmailCustomAttachmentSerializer(payload)
        return Response({"success": True, "data": serializer.data}, status=status.HTTP_201_CREATED)


class BulkEmailAttachmentDeleteAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, attachment_id: int):
        try:
            BulkEmailCustomAttachmentService.delete_upload(
                attachment_id=attachment_id,
                user=request.user,
            )
        except ValidationError as exc:
            message = exc.messages[0] if getattr(exc, "messages", None) else str(exc)
            return Response(
                {"success": False, "error": {"code": "VALIDATION_ERROR", "message": message}},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response({"success": True, "data": {"id": attachment_id}})
