from __future__ import annotations

import tempfile
from datetime import timedelta
from unittest.mock import Mock, patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.candidates.models import Candidate
from apps.email_sync.choices import BulkEmailBatchStatus, BulkEmailErrorCode, BulkEmailRecipientStatus
from apps.email_sync.models import BulkEmailBatch, BulkEmailCustomAttachment, EmailLog
from apps.email_sync.models import BulkEmailRecipient
from apps.email_sync.services.bulk_email_attachment_service import load_attachments_for_recipient
from apps.email_sync.services.base_service import BaseEmailService
from apps.email_sync.services.bulk_email_custom_attachment_service import (
    BulkEmailAttachmentLoadError,
    BulkEmailCustomAttachmentService,
    cleanup_batch_custom_attachments,
    cleanup_orphaned_uploads,
)
from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor
from apps.email_sync.services.bulk_email_batch_service import BulkEmailBatchService
from apps.email_sync.services.outlook_mail_sender import OutlookMailSender
from apps.email_sync.services.bulk_email_upload_config import get_bulk_email_upload_config
from core.enums import DirectionChoice, EmailProviderChoice


@override_settings(
    USE_S3=False,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=tempfile.mkdtemp(prefix="bulk-email-custom-attach-media-"),
)
class BulkEmailCustomAttachmentTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(email="custom-attach@example.com", password="x")
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Custom Attach Candidate",
            primary_email="custom@example.com",
        )

    def _fake_send(self, **kwargs):
        candidate = kwargs["candidate"]
        return EmailLog.objects.create(
            user=self.user,
            candidate=candidate,
            provider=EmailProviderChoice.OUTLOOK,
            direction=DirectionChoice.OUTBOUND,
            message_id=f"custom-attach-{candidate.pk}-{timezone.now().timestamp()}",
            sender="shared@example.com",
            recipient=kwargs.get("to_addresses", ["x@y.com"])[0],
            subject=kwargs.get("subject", "Subject"),
            body_text=kwargs.get("body_html", ""),
            sent_at=timezone.now(),
            mailbox="shared@example.com",
        )

    def test_config_api_exposes_upload_settings(self):
        response = self.client.get("/emails/bulk-email/config/")
        self.assertEqual(response.status_code, 200)
        upload_config = response.data["data"]["upload_config"]
        self.assertIn("max_file_size_mb", upload_config)
        self.assertIn("allowed_extensions", upload_config)
        self.assertIn("pdf", upload_config["allowed_extensions"])

    @override_settings(EMAIL_ATTACHMENT_MAX_FILE_SIZE_MB=1)
    def test_upload_rejects_invalid_extension(self):
        upload = SimpleUploadedFile("script.exe", b"bad", content_type="application/octet-stream")
        response = self.client.post("/emails/bulk-email/attachments/", {"file": upload}, format="multipart")
        self.assertEqual(response.status_code, 400)
        self.assertIn("not allowed", response.data["error"]["message"])

    @override_settings(EMAIL_ATTACHMENT_MAX_FILE_SIZE_MB=1)
    def test_upload_rejects_oversized_file(self):
        upload = SimpleUploadedFile("large.pdf", b"x" * (2 * 1024 * 1024), content_type="application/pdf")
        response = self.client.post("/emails/bulk-email/attachments/", {"file": upload}, format="multipart")
        self.assertEqual(response.status_code, 400)
        self.assertIn("Maximum file size is 1 MB", response.data["error"]["message"])

    @override_settings(EMAIL_ATTACHMENT_MAX_TOTAL_SIZE_MB=1)
    def test_upload_rejects_total_size_exceeded(self):
        first = SimpleUploadedFile("one.pdf", b"x" * 600_000, content_type="application/pdf")
        second = SimpleUploadedFile("two.pdf", b"y" * 600_000, content_type="application/pdf")
        first_response = self.client.post("/emails/bulk-email/attachments/", {"file": first}, format="multipart")
        self.assertEqual(first_response.status_code, 201)
        attachment_id = first_response.data["data"]["id"]
        second_response = self.client.post(
            "/emails/bulk-email/attachments/",
            {"file": second, "existing_attachment_ids": str(attachment_id)},
            format="multipart",
        )
        self.assertEqual(second_response.status_code, 400)
        self.assertIn("Total attachment size cannot exceed", second_response.data["error"]["message"])

    def test_upload_rejects_duplicate_filename(self):
        first = SimpleUploadedFile("duplicate.pdf", b"first", content_type="application/pdf")
        second = SimpleUploadedFile("duplicate.pdf", b"second", content_type="application/pdf")
        first_response = self.client.post("/emails/bulk-email/attachments/", {"file": first}, format="multipart")
        self.assertEqual(first_response.status_code, 201)
        attachment_id = first_response.data["data"]["id"]
        second_response = self.client.post(
            "/emails/bulk-email/attachments/",
            {"file": second, "existing_attachment_ids": str(attachment_id)},
            format="multipart",
        )
        self.assertEqual(second_response.status_code, 400)
        self.assertIn("Duplicate filenames", second_response.data["error"]["message"])

    def test_upload_rejects_invalid_existing_attachment_id_string(self):
        upload = SimpleUploadedFile("offer.pdf", b"offer bytes", content_type="application/pdf")
        response = self.client.post(
            "/emails/bulk-email/attachments/",
            {"file": upload, "existing_attachment_ids": ["abc"]},
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("existing_attachment_ids", response.data["error"]["message"])

    def test_upload_rejects_empty_existing_attachment_id(self):
        upload = SimpleUploadedFile("offer.pdf", b"offer bytes", content_type="application/pdf")
        response = self.client.post(
            "/emails/bulk-email/attachments/",
            {"file": upload, "existing_attachment_ids": ""},
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("existing_attachment_ids", response.data["error"]["message"])

    def test_upload_rejects_mixed_existing_attachment_ids(self):
        upload = SimpleUploadedFile("offer.pdf", b"offer bytes", content_type="application/pdf")
        response = self.client.post(
            "/emails/bulk-email/attachments/",
            {"file": upload, "existing_attachment_ids": ["1", "abc"]},
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("existing_attachment_ids", response.data["error"]["message"])

    def test_upload_rejects_null_existing_attachment_ids(self):
        upload = SimpleUploadedFile("offer.pdf", b"offer bytes", content_type="application/pdf")
        response = self.client.post(
            "/emails/bulk-email/attachments/",
            {"file": upload, "existing_attachment_ids": ["1", None]},
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("existing_attachment_ids", response.data["error"]["message"])

    def test_upload_rejects_duplicate_existing_attachment_ids(self):
        first = self.client.post(
            "/emails/bulk-email/attachments/",
            {"file": SimpleUploadedFile("dup-a.pdf", b"a", content_type="application/pdf")},
            format="multipart",
        )
        attachment_id = first.data["data"]["id"]
        response = self.client.post(
            "/emails/bulk-email/attachments/",
            {
                "file": SimpleUploadedFile("dup-b.pdf", b"b", content_type="application/pdf"),
                "existing_attachment_ids": f"{attachment_id},{attachment_id}",
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("Duplicate existing_attachment_ids", response.data["error"]["message"])

    def test_upload_rejects_missing_existing_attachment_ids(self):
        upload = SimpleUploadedFile("offer.pdf", b"offer bytes", content_type="application/pdf")
        response = self.client.post(
            "/emails/bulk-email/attachments/",
            {"file": upload, "existing_attachment_ids": [999999]},
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("invalid", response.data["error"]["message"].lower())

    def test_upload_success_and_delete(self):
        upload = SimpleUploadedFile("offer.docx", b"offer bytes", content_type="application/vnd.openxmlformats")
        response = self.client.post("/emails/bulk-email/attachments/", {"file": upload}, format="multipart")
        self.assertEqual(response.status_code, 201)
        attachment_id = response.data["data"]["id"]
        self.assertEqual(response.data["data"]["filename"], "offer.docx")
        row = BulkEmailCustomAttachment.objects.get(pk=attachment_id)
        storage = row.file.storage
        stored_path = row.file.name

        with patch.object(storage, "delete") as delete_storage:
            delete = self.client.delete(f"/emails/bulk-email/attachments/{attachment_id}/")
        self.assertEqual(delete.status_code, 200)
        self.assertFalse(BulkEmailCustomAttachment.objects.filter(pk=attachment_id).exists())
        retained = BulkEmailCustomAttachment.all_objects.get(pk=attachment_id)
        self.assertFalse(retained.is_active)
        self.assertTrue(storage.exists(stored_path))
        delete_storage.assert_not_called()

    @patch("apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate")
    def test_custom_attachments_merge_into_graph_payload(self, send_mock):
        upload = SimpleUploadedFile("portfolio.pdf", b"%PDF portfolio", content_type="application/pdf")
        uploaded = BulkEmailCustomAttachmentService.upload(user=self.user, uploaded_file=upload)
        batch = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Subject",
            body_html_template="<p>Body</p>",
            status="processing",
            request_key="custom-merge",
        )
        BulkEmailCustomAttachment.objects.filter(pk=uploaded.pk).update(batch=batch)

        attachments, skip_reason = load_attachments_for_recipient(
            candidate=self.candidate,
            job=None,
            attachment_types=[],
            batch=batch,
        )
        self.assertIsNone(skip_reason)
        self.assertEqual(len(attachments), 1)
        self.assertEqual(attachments[0].name, "portfolio.pdf")

        storage = uploaded.file.storage
        stored_path = uploaded.file.name
        with patch.object(storage, "delete") as delete_storage:
            cleanup_batch_custom_attachments(batch_id=batch.pk)
        self.assertFalse(BulkEmailCustomAttachment.objects.filter(batch=batch).exists())
        self.assertEqual(
            BulkEmailCustomAttachment.all_objects.filter(batch=batch, is_active=False).count(),
            1,
        )
        self.assertTrue(storage.exists(stored_path))
        delete_storage.assert_not_called()

    def test_cleanup_orphaned_uploads_preserves_storage_object(self):
        uploaded = BulkEmailCustomAttachmentService.upload(
            user=self.user,
            uploaded_file=SimpleUploadedFile("orphan.pdf", b"orphan", content_type="application/pdf"),
        )
        BulkEmailCustomAttachment.objects.filter(pk=uploaded.pk).update(
            created_at=timezone.now() - timedelta(hours=25),
        )
        row = BulkEmailCustomAttachment.objects.get(pk=uploaded.pk)
        storage = row.file.storage
        stored_path = row.file.name

        with patch.object(storage, "delete") as delete_storage:
            deleted = cleanup_orphaned_uploads(user=self.user)

        self.assertEqual(deleted, 1)
        self.assertFalse(BulkEmailCustomAttachment.objects.filter(pk=uploaded.pk).exists())
        retained = BulkEmailCustomAttachment.all_objects.get(pk=uploaded.pk)
        self.assertFalse(retained.is_active)
        self.assertTrue(storage.exists(stored_path))
        delete_storage.assert_not_called()

    def test_bulk_delete_by_message_ids_soft_deletes_email_log(self):
        email_log = EmailLog.objects.create(
            user=self.user,
            candidate=self.candidate,
            provider=EmailProviderChoice.OUTLOOK,
            direction=DirectionChoice.OUTBOUND,
            message_id="graph-removed-item",
            sender="shared@example.com",
            recipient="candidate@example.com",
            subject="Subject",
            body_text="Body",
            sent_at=timezone.now(),
            mailbox="shared@example.com",
        )

        deleted = BaseEmailService().bulk_delete_by_message_ids(["graph-removed-item"])

        self.assertEqual(deleted, 1)
        self.assertFalse(EmailLog.objects.filter(pk=email_log.pk).exists())
        retained = EmailLog.all_objects.get(pk=email_log.pk)
        self.assertFalse(retained.is_active)

    def test_cleanup_pending_email_log_soft_deletes_row(self):
        batch = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Subject",
            body_html_template="<p>Body</p>",
            status="processing",
            request_key="cleanup-pending-email-log",
        )
        email_log = EmailLog.objects.create(
            user=self.user,
            candidate=self.candidate,
            provider=EmailProviderChoice.OUTLOOK,
            direction=DirectionChoice.OUTBOUND,
            message_id="pending-log",
            sender="shared@example.com",
            recipient="candidate@example.com",
            subject="Pending",
            body_text="Pending body",
            sent_at=timezone.now(),
            mailbox="shared@example.com",
            metadata={"bulk_email_dispatch_state": "pre_send"},
        )
        recipient = BulkEmailRecipient.objects.create(
            batch=batch,
            candidate=self.candidate,
            resolved_to_email=self.candidate.primary_email,
            email_log=email_log,
        )

        BulkEmailBatchProcessor(user=self.user)._cleanup_pending_email_log(recipient)

        recipient.refresh_from_db()
        self.assertIsNone(recipient.email_log_id)
        self.assertFalse(EmailLog.objects.filter(pk=email_log.pk).exists())
        retained = EmailLog.all_objects.get(pk=email_log.pk)
        self.assertFalse(retained.is_active)

    def test_outlook_send_failure_soft_deletes_created_email_log(self):
        client = Mock()
        client.mailbox = "shared@example.com"
        client.send_mail.side_effect = RuntimeError("graph down")

        with self.assertRaises(RuntimeError):
            OutlookMailSender(user=self.user, client=client).send_new_to_candidate(
                candidate=self.candidate,
                subject="Subject",
                body_html="<p>Body</p>",
                to_addresses=[self.candidate.primary_email],
            )

        self.assertEqual(EmailLog.objects.count(), 0)
        retained = EmailLog.all_objects.get(message_id__startswith=f"sent-{self.candidate.pk}-")
        self.assertFalse(retained.is_active)

    def test_multiple_custom_attachments_load_together(self):
        first = BulkEmailCustomAttachmentService.upload(
            user=self.user,
            uploaded_file=SimpleUploadedFile("one.pdf", b"one", content_type="application/pdf"),
        )
        second = BulkEmailCustomAttachmentService.upload(
            user=self.user,
            uploaded_file=SimpleUploadedFile("two.pdf", b"two", content_type="application/pdf"),
            existing_filenames=[first.original_filename],
            existing_total_bytes=first.size_bytes,
        )
        batch = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Subject",
            body_html_template="<p>Body</p>",
            status="processing",
            request_key="multi-custom",
        )
        BulkEmailCustomAttachment.objects.filter(pk__in=[first.pk, second.pk]).update(batch=batch)
        attachments, skip_reason = load_attachments_for_recipient(
            candidate=self.candidate,
            job=None,
            attachment_types=[],
            batch=batch,
        )
        self.assertIsNone(skip_reason)
        self.assertEqual(len(attachments), 2)

    def test_missing_custom_attachment_file_returns_attachment_unavailable(self):
        uploaded = BulkEmailCustomAttachmentService.upload(
            user=self.user,
            uploaded_file=SimpleUploadedFile("missing.pdf", b"missing", content_type="application/pdf"),
        )
        batch = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Subject",
            body_html_template="<p>Body</p>",
            status="processing",
            request_key="missing-custom-file",
        )
        BulkEmailCustomAttachment.objects.filter(pk=uploaded.pk).update(batch=batch)
        BulkEmailCustomAttachment.objects.filter(pk=uploaded.pk).update(
            file="bulk_email_custom_attachments/missing.pdf"
        )

        attachments, skip_reason = load_attachments_for_recipient(
            candidate=self.candidate,
            job=None,
            attachment_types=[],
            batch=batch,
        )
        self.assertEqual(attachments, [])
        self.assertEqual(skip_reason, "ATTACHMENT_UNAVAILABLE")

    def test_unreadable_custom_attachment_returns_attachment_unavailable(self):
        uploaded = BulkEmailCustomAttachmentService.upload(
            user=self.user,
            uploaded_file=SimpleUploadedFile("unreadable.pdf", b"blocked", content_type="application/pdf"),
        )
        batch = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Subject",
            body_html_template="<p>Body</p>",
            status="processing",
            request_key="unreadable-custom-file",
        )
        BulkEmailCustomAttachment.objects.filter(pk=uploaded.pk).update(batch=batch)
        row = BulkEmailCustomAttachment.objects.get(pk=uploaded.pk)

        with patch("django.db.models.fields.files.FieldFile.open", side_effect=PermissionError("denied")):
            attachments, skip_reason = load_attachments_for_recipient(
                candidate=self.candidate,
                job=None,
                attachment_types=[],
                batch=batch,
            )
        self.assertEqual(attachments, [])
        self.assertEqual(skip_reason, "ATTACHMENT_UNAVAILABLE")

    def test_deleted_custom_attachment_returns_attachment_unavailable(self):
        uploaded = BulkEmailCustomAttachmentService.upload(
            user=self.user,
            uploaded_file=SimpleUploadedFile("deleted.pdf", b"gone", content_type="application/pdf"),
        )
        batch = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Subject",
            body_html_template="<p>Body</p>",
            status="processing",
            request_key="deleted-custom-file",
        )
        BulkEmailCustomAttachment.objects.filter(pk=uploaded.pk).update(batch=batch)
        BulkEmailCustomAttachment.objects.filter(pk=uploaded.pk).update(file="")

        attachments, skip_reason = load_attachments_for_recipient(
            candidate=self.candidate,
            job=None,
            attachment_types=[],
            batch=batch,
        )
        self.assertEqual(attachments, [])
        self.assertEqual(skip_reason, "ATTACHMENT_UNAVAILABLE")

    def test_storage_read_failure_returns_attachment_unavailable(self):
        uploaded = BulkEmailCustomAttachmentService.upload(
            user=self.user,
            uploaded_file=SimpleUploadedFile("storage.pdf", b"storage", content_type="application/pdf"),
        )
        batch = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Subject",
            body_html_template="<p>Body</p>",
            status="processing",
            request_key="storage-read-failure",
        )
        BulkEmailCustomAttachment.objects.filter(pk=uploaded.pk).update(batch=batch)

        with patch(
            "apps.email_sync.services.bulk_email_custom_attachment_service.BulkEmailCustomAttachmentService.load_custom_attachments",
            side_effect=BulkEmailAttachmentLoadError("storage read failure"),
        ):
            attachments, skip_reason = load_attachments_for_recipient(
                candidate=self.candidate,
                job=None,
                attachment_types=[],
                batch=batch,
            )
        self.assertEqual(attachments, [])
        self.assertEqual(skip_reason, "ATTACHMENT_UNAVAILABLE")

    def test_refresh_counts_preserves_custom_attachments_for_partial_batch(self):
        attachment = BulkEmailCustomAttachmentService.upload(
            user=self.user,
            uploaded_file=SimpleUploadedFile("partial.pdf", b"partial", content_type="application/pdf"),
        )
        second_candidate = Candidate.objects.create(
            user=self.user,
            full_name="Second Candidate",
            primary_email="second@example.com",
        )
        batch = BulkEmailBatchService.create_batch(
            user=self.user,
            subject="Subject",
            body_html="<p>Body</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="partial-preserve",
            custom_attachment_ids=[attachment.pk],
            recipients=[
                {"candidate_id": self.candidate.pk},
                {"candidate_id": second_candidate.pk},
            ],
        )
        rows = list(batch.recipients.order_by("id"))
        rows[0].status = BulkEmailRecipientStatus.SENT
        rows[0].sent_at = timezone.now()
        rows[0].save(update_fields=["status", "sent_at", "updated_at"])
        rows[1].status = BulkEmailRecipientStatus.FAILED
        rows[1].error_code = BulkEmailErrorCode.GRAPH_TIMEOUT
        rows[1].error_message = "Timeout"
        rows[1].save(update_fields=["status", "error_code", "error_message", "updated_at"])

        BulkEmailBatchService.refresh_counts(batch_id=batch.pk)
        batch.refresh_from_db()
        self.assertEqual(batch.status, BulkEmailBatchStatus.PARTIAL)
        self.assertTrue(BulkEmailCustomAttachment.objects.filter(batch_id=batch.pk).exists())

    def test_refresh_counts_preserves_custom_attachments_for_failed_batch(self):
        attachment = BulkEmailCustomAttachmentService.upload(
            user=self.user,
            uploaded_file=SimpleUploadedFile("failed.pdf", b"failed", content_type="application/pdf"),
        )
        batch = BulkEmailBatchService.create_batch(
            user=self.user,
            subject="Subject",
            body_html="<p>Body</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="failed-preserve",
            custom_attachment_ids=[attachment.pk],
            recipients=[{"candidate_id": self.candidate.pk}],
        )
        recipient = batch.recipients.get()
        recipient.status = BulkEmailRecipientStatus.FAILED
        recipient.error_code = BulkEmailErrorCode.GRAPH_TIMEOUT
        recipient.error_message = "Timeout"
        recipient.save(update_fields=["status", "error_code", "error_message", "updated_at"])

        BulkEmailBatchService.refresh_counts(batch_id=batch.pk)
        batch.refresh_from_db()
        self.assertEqual(batch.status, BulkEmailBatchStatus.FAILED)
        self.assertTrue(BulkEmailCustomAttachment.objects.filter(batch_id=batch.pk).exists())

    @patch("apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate")
    def test_retry_after_partial_success_reuses_custom_attachments_and_cleans_up_after_success(self, send_mock):
        attachment = BulkEmailCustomAttachmentService.upload(
            user=self.user,
            uploaded_file=SimpleUploadedFile("retry-partial.pdf", b"retry-partial", content_type="application/pdf"),
        )
        second_candidate = Candidate.objects.create(
            user=self.user,
            full_name="Retry Second",
            primary_email="retry-second@example.com",
        )
        batch = BulkEmailBatchService.create_batch(
            user=self.user,
            subject="Subject",
            body_html="<p>Body</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="retry-partial-custom",
            custom_attachment_ids=[attachment.pk],
            recipients=[
                {"candidate_id": self.candidate.pk},
                {"candidate_id": second_candidate.pk},
            ],
        )
        sent_attachment_sets: list[list[str]] = []

        def _fake_send(**kwargs):
            sent_attachment_sets.append([item.name for item in kwargs.get("attachments") or []])
            return self._fake_send(**kwargs)

        send_mock.side_effect = _fake_send
        rows = list(batch.recipients.order_by("id"))
        rows[0].status = BulkEmailRecipientStatus.SENT
        rows[0].sent_at = timezone.now()
        rows[0].save(update_fields=["status", "sent_at", "updated_at"])
        rows[1].status = BulkEmailRecipientStatus.FAILED
        rows[1].error_code = BulkEmailErrorCode.GRAPH_TIMEOUT
        rows[1].error_message = "Timeout"
        rows[1].save(update_fields=["status", "error_code", "error_message", "updated_at"])
        BulkEmailBatchService.refresh_counts(batch_id=batch.pk)

        retried_batch = BulkEmailBatchService.retry_failed_recipients(batch=batch, user=self.user)
        self.assertEqual(retried_batch.pk, batch.pk)
        self.assertTrue(BulkEmailCustomAttachment.objects.filter(batch_id=batch.pk).exists())

        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch.pk, limit=5)
        batch.refresh_from_db()
        self.assertEqual(batch.status, BulkEmailBatchStatus.COMPLETED)
        self.assertEqual(sent_attachment_sets, [["retry-partial.pdf"]])
        self.assertFalse(BulkEmailCustomAttachment.objects.filter(batch_id=batch.pk).exists())

    @patch("apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate")
    def test_retry_after_complete_failure_reuses_custom_attachments_and_cleans_up_after_success(self, send_mock):
        attachment = BulkEmailCustomAttachmentService.upload(
            user=self.user,
            uploaded_file=SimpleUploadedFile("retry-failed.pdf", b"retry-failed", content_type="application/pdf"),
        )
        batch = BulkEmailBatchService.create_batch(
            user=self.user,
            subject="Subject",
            body_html="<p>Body</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="retry-failed-custom",
            custom_attachment_ids=[attachment.pk],
            recipients=[{"candidate_id": self.candidate.pk}],
        )
        recipient = batch.recipients.get()
        recipient.status = BulkEmailRecipientStatus.FAILED
        recipient.error_code = BulkEmailErrorCode.GRAPH_TIMEOUT
        recipient.error_message = "Timeout"
        recipient.save(update_fields=["status", "error_code", "error_message", "updated_at"])
        BulkEmailBatchService.refresh_counts(batch_id=batch.pk)
        batch.refresh_from_db()
        self.assertEqual(batch.status, BulkEmailBatchStatus.FAILED)
        self.assertTrue(BulkEmailCustomAttachment.objects.filter(batch_id=batch.pk).exists())

        send_mock.side_effect = self._fake_send
        retried_batch = BulkEmailBatchService.retry_failed_recipients(batch=batch, user=self.user)
        self.assertEqual(retried_batch.pk, batch.pk)
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch.pk, limit=5)
        batch.refresh_from_db()
        self.assertEqual(batch.status, BulkEmailBatchStatus.COMPLETED)
        self.assertFalse(BulkEmailCustomAttachment.objects.filter(batch_id=batch.pk).exists())

    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_send_links_custom_attachments_and_cleans_up_after_completion(self, kickoff_mock):
        upload = SimpleUploadedFile("brief.pdf", b"brief", content_type="application/pdf")
        uploaded = self.client.post("/emails/bulk-email/attachments/", {"file": upload}, format="multipart")
        attachment_id = uploaded.data["data"]["id"]
        send = self.client.post(
            "/emails/bulk-email/send/",
            {
                "subject": "Hello {{candidate_name}}",
                "body_html": "<p>Hi {{candidate_name}}</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
                "attachment_types": [],
                "custom_attachment_ids": [attachment_id],
                "request_key": "custom-send",
                "recipients": [{"candidate_id": self.candidate.pk}],
            },
            format="json",
        )
        self.assertEqual(send.status_code, 201)
        batch_id = send.data["data"]["batch_id"]
        row = BulkEmailCustomAttachment.objects.get(pk=attachment_id)
        self.assertEqual(row.batch_id, batch_id)

        from apps.email_sync.models import BulkEmailRecipient
        from apps.email_sync.services.bulk_email_batch_service import BulkEmailBatchService

        BulkEmailRecipient.objects.filter(batch_id=batch_id).update(status="sent")
        BulkEmailBatchService.refresh_counts(batch_id=batch_id)
        self.assertFalse(BulkEmailCustomAttachment.objects.filter(batch_id=batch_id).exists())
        kickoff_mock.assert_called_once()

    @override_settings(EMAIL_ATTACHMENT_MAX_TOTAL_SIZE_MB=1)
    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_send_allows_total_attachments_under_limit(self, kickoff_mock):
        candidate = Candidate.objects.create(
            user=self.user,
            full_name="Under Limit",
            primary_email="under-limit@example.com",
            resume=SimpleUploadedFile("resume.pdf", b"r" * 300_000, content_type="application/pdf"),
        )
        uploaded = self.client.post(
            "/emails/bulk-email/attachments/",
            {"file": SimpleUploadedFile("cover.pdf", b"c" * 300_000, content_type="application/pdf")},
            format="multipart",
        )
        response = self.client.post(
            "/emails/bulk-email/send/",
            {
                "subject": "Hello",
                "body_html": "<p>Hi</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
                "attachment_types": ["resume"],
                "custom_attachment_ids": [uploaded.data["data"]["id"]],
                "request_key": "under-limit-batch",
                "recipients": [{"candidate_id": candidate.pk}],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        kickoff_mock.assert_called_once()

    @override_settings(EMAIL_ATTACHMENT_MAX_TOTAL_SIZE_MB=1)
    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_send_allows_total_attachments_exactly_at_limit(self, kickoff_mock):
        exact_bytes = 512 * 1024
        candidate = Candidate.objects.create(
            user=self.user,
            full_name="Exact Limit",
            primary_email="exact-limit@example.com",
            resume=SimpleUploadedFile("resume.pdf", b"r" * exact_bytes, content_type="application/pdf"),
        )
        uploaded = self.client.post(
            "/emails/bulk-email/attachments/",
            {"file": SimpleUploadedFile("cover.pdf", b"c" * exact_bytes, content_type="application/pdf")},
            format="multipart",
        )
        response = self.client.post(
            "/emails/bulk-email/send/",
            {
                "subject": "Hello",
                "body_html": "<p>Hi</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
                "attachment_types": ["resume"],
                "custom_attachment_ids": [uploaded.data["data"]["id"]],
                "request_key": "exact-limit-batch",
                "recipients": [{"candidate_id": candidate.pk}],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        kickoff_mock.assert_called_once()

    @override_settings(EMAIL_ATTACHMENT_MAX_TOTAL_SIZE_MB=1)
    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_send_rejects_total_attachments_above_limit_before_batch_creation(self, kickoff_mock):
        candidate = Candidate.objects.create(
            user=self.user,
            full_name="Over Limit",
            primary_email="over-limit@example.com",
            resume=SimpleUploadedFile("resume.pdf", b"r" * 700_000, content_type="application/pdf"),
        )
        uploaded = self.client.post(
            "/emails/bulk-email/attachments/",
            {"file": SimpleUploadedFile("cover.pdf", b"c" * 500_000, content_type="application/pdf")},
            format="multipart",
        )
        attachment_id = uploaded.data["data"]["id"]
        response = self.client.post(
            "/emails/bulk-email/send/",
            {
                "subject": "Hello",
                "body_html": "<p>Hi</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
                "attachment_types": ["resume"],
                "custom_attachment_ids": [attachment_id],
                "request_key": "over-limit-batch",
                "recipients": [{"candidate_id": candidate.pk}],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("attachment", response.data["error"]["message"].lower())
        self.assertFalse(BulkEmailBatch.objects.filter(request_key="over-limit-batch").exists())
        self.assertTrue(BulkEmailCustomAttachment.objects.filter(pk=attachment_id, batch_id__isnull=True).exists())
        kickoff_mock.assert_not_called()

    @override_settings(EMAIL_ATTACHMENT_MAX_TOTAL_SIZE_MB=1)
    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_send_rejects_when_custom_attachment_pushes_total_over_limit(self, kickoff_mock):
        candidate = Candidate.objects.create(
            user=self.user,
            full_name="Custom Push",
            primary_email="custom-push@example.com",
            resume=SimpleUploadedFile("resume.pdf", b"r" * 800_000, content_type="application/pdf"),
        )
        uploaded = self.client.post(
            "/emails/bulk-email/attachments/",
            {"file": SimpleUploadedFile("cover.pdf", b"c" * 300_000, content_type="application/pdf")},
            format="multipart",
        )
        attachment_id = uploaded.data["data"]["id"]
        response = self.client.post(
            "/emails/bulk-email/send/",
            {
                "subject": "Hello",
                "body_html": "<p>Hi</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
                "attachment_types": ["resume"],
                "custom_attachment_ids": [attachment_id],
                "request_key": "custom-push-limit",
                "recipients": [{"candidate_id": candidate.pk}],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertFalse(BulkEmailBatch.objects.filter(request_key="custom-push-limit").exists())
        self.assertTrue(BulkEmailCustomAttachment.objects.filter(pk=attachment_id, batch_id__isnull=True).exists())
        kickoff_mock.assert_not_called()

    def test_get_upload_config_reads_env_settings(self):
        with override_settings(
            EMAIL_ATTACHMENT_MAX_FILE_SIZE_MB=12,
            EMAIL_ATTACHMENT_MAX_TOTAL_SIZE_MB=30,
            EMAIL_ATTACHMENT_ALLOWED_EXTENSIONS=["pdf", "txt"],
        ):
            config = get_bulk_email_upload_config()
            self.assertEqual(config["max_file_size_mb"], 12)
            self.assertEqual(config["max_total_size_mb"], 30)
            self.assertEqual(config["allowed_extensions"], ["pdf", "txt"])
