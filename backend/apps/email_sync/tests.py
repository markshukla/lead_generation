from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone

from apps.email_sync.models import EmailLog
from apps.email_sync.services.base_service import BaseEmailService
from apps.email_sync.utils.email_revision import (
    append_content_revision,
    compute_content_hash,
)
from apps.email_sync.utils.sync_options import (
    get_outlook_auto_paginate,
    get_outlook_max_pages_per_sync,
    get_outlook_max_rounds_per_request,
    get_outlook_sync_mode,
    normalize_outlook_folder,
)


class GetOutlookSyncModeTests(SimpleTestCase):
    @override_settings(OUTLOOK_SYNC_MODE="incremental")
    def test_defaults_to_incremental(self):
        mode, error = get_outlook_sync_mode()
        self.assertIsNone(error)
        self.assertEqual(mode, "incremental")

    @override_settings(OUTLOOK_SYNC_MODE="full")
    def test_reads_env_setting(self):
        mode, error = get_outlook_sync_mode()
        self.assertIsNone(error)
        self.assertEqual(mode, "full")

    @override_settings(OUTLOOK_SYNC_MODE="FULL")
    def test_normalizes_case(self):
        mode, error = get_outlook_sync_mode()
        self.assertIsNone(error)
        self.assertEqual(mode, "full")

    @override_settings(OUTLOOK_SYNC_MODE="delta")
    def test_rejects_invalid_mode(self):
        mode, error = get_outlook_sync_mode()
        self.assertIsNone(mode)
        self.assertIn("OUTLOOK_SYNC_MODE must be one of", error)


class GetOutlookMaxPagesTests(SimpleTestCase):
    @override_settings(OUTLOOK_MAX_PAGES_PER_SYNC=5)
    def test_reads_env_setting(self):
        self.assertEqual(get_outlook_max_pages_per_sync(), 5)


class GetOutlookPaginationTests(SimpleTestCase):
    @override_settings(OUTLOOK_SYNC_AUTO_PAGINATE=False)
    def test_auto_paginate_off(self):
        self.assertFalse(get_outlook_auto_paginate())

    @override_settings(OUTLOOK_SYNC_MAX_ROUNDS_PER_REQUEST=10)
    def test_max_rounds(self):
        self.assertEqual(get_outlook_max_rounds_per_request(), 10)


class EmailRevisionUtilsTests(SimpleTestCase):
    def test_compute_content_hash_changes_with_subject(self):
        base = {"subject": "Hello", "body_text": "Body", "sender": "a@b.com"}
        other = {**base, "subject": "Updated"}
        self.assertNotEqual(compute_content_hash(base), compute_content_hash(other))

    def test_append_revision_preserves_prior_body(self):
        class _Row:
            subject = "Old subject"
            body_text = "Old body"
            sender = "old@x.com"
            recipient = "to@x.com"
            cc = ""
            bcc = ""
            sent_at = None
            internet_message_id = ""
            sync_version = 1
            metadata = {"foo": "bar"}

        meta = append_content_revision({}, _Row(), max_revisions=5)
        self.assertEqual(len(meta["revisions"]), 1)
        self.assertEqual(meta["revisions"][0]["subject"], "Old subject")
        self.assertEqual(meta["revisions"][0]["body_text"], "Old body")


class BulkProcessEmailsTests(TestCase):
    def setUp(self):
        self.service = BaseEmailService()
        self.service.provider_name = "outlook"

    def _parsed(self, message_id: str, subject: str = "Subject", body: str = "Body"):
        return {
            "message_id": message_id,
            "subject": subject,
            "body_text": body,
            "sender": "sender@example.com",
            "recipient": "recipient@example.com",
            "sent_at": timezone.now(),
            "mailbox": "inbox@example.com",
        }

    def test_creates_row_with_content_hash(self):
        result = self.service.bulk_process_emails([self._parsed("msg-create-1")])
        self.assertEqual(result.created, 1)
        row = EmailLog.objects.get(message_id="msg-create-1")
        self.assertIn("content_hash", row.metadata)
        self.assertEqual(row.metadata.get("revisions"), [])

    def test_content_change_appends_revision(self):
        self.service.bulk_process_emails([self._parsed("msg-rev-1", subject="V1")])
        result = self.service.bulk_process_emails([self._parsed("msg-rev-1", subject="V2")])
        self.assertEqual(result.content_changed, 1)
        row = EmailLog.objects.get(message_id="msg-rev-1")
        self.assertEqual(row.subject, "V2")
        self.assertEqual(len(row.metadata["revisions"]), 1)
        self.assertEqual(row.metadata["revisions"][0]["subject"], "V1")
        self.assertEqual(row.sync_version, 1)

    def test_unchanged_resync_is_skipped(self):
        parsed = self._parsed("msg-skip-1")
        self.service.bulk_process_emails([parsed])
        result = self.service.bulk_process_emails([parsed])
        self.assertEqual(result.skipped, 1)
        self.assertEqual(result.updated, 0)


class NormalizeOutlookFolderTests(SimpleTestCase):
    def test_uses_default_when_missing(self):
        folder, error = normalize_outlook_folder(None, default_folder="Inbox")
        self.assertIsNone(error)
        self.assertEqual(folder, "Inbox")

    def test_accepts_well_known_name_case_insensitive(self):
        folder, error = normalize_outlook_folder("inbox", default_folder="SentItems")
        self.assertIsNone(error)
        self.assertEqual(folder, "Inbox")

    def test_rejects_invalid_folder(self):
        folder, error = normalize_outlook_folder("string", default_folder="Inbox")
        self.assertIsNone(folder)
        self.assertIn("Invalid Outlook folder", error)

    def test_accepts_graph_folder_guid(self):
        guid = "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
        folder, error = normalize_outlook_folder(guid, default_folder="Inbox")
        self.assertIsNone(error)
        self.assertEqual(folder, guid)


class BuildOutlookAttachmentMetadataTests(TestCase):
    def test_keeps_file_attachments_and_skips_inline(self):
        from apps.email_sync.services.outlook_service import _build_outlook_attachment_metadata

        graph_items = [
            {
                "@odata.type": "#microsoft.graph.fileAttachment",
                "id": "att-1",
                "name": "invoice.pdf",
                "size": 1200,
                "contentType": "application/pdf",
                "isInline": False,
            },
            {
                "@odata.type": "#microsoft.graph.fileAttachment",
                "id": "att-inline",
                "name": "logo.png",
                "size": 300,
                "contentType": "image/png",
                "isInline": True,
            },
            {
                "@odata.type": "#microsoft.graph.itemAttachment",
                "id": "att-item",
                "name": "message",
                "size": 0,
            },
        ]
        meta = _build_outlook_attachment_metadata(graph_items)
        self.assertEqual(len(meta), 1)
        self.assertEqual(meta[0]["id"], "att-1")
        self.assertEqual(meta[0]["name"], "invoice.pdf")
        self.assertIsNone(meta[0]["stored_path"])


class HasAttachmentsUtilTests(TestCase):
    def test_recognizes_s3_https_url(self):
        from apps.email_sync.utils import has_attachments

        self.assertTrue(
            has_attachments(
                [
                    {
                        "id": "x",
                        "stored_path": "https://bucket.s3.ap-south-1.amazonaws.com/attachments/2026/06/18/file.pdf",
                    }
                ]
            )
        )


class OutlookAttachmentEnrichmentTests(TestCase):
    def setUp(self):
        from django.contrib.auth import get_user_model

        from apps.email_sync.services.outlook_service import OutlookService
        from core.enums import EmailProviderChoice

        self.OutlookService = OutlookService
        self.EmailProviderChoice = EmailProviderChoice
        self.user = get_user_model().objects.create_user(
            email="outlook-att@example.com",
            password="x",
        )
        self.service = OutlookService(user=self.user)
        self.email_log = EmailLog.objects.create(
            user=self.user,
            provider=EmailProviderChoice.OUTLOOK,
            message_id="graph-msg-1",
            sender="sender@example.com",
            recipient="recipient@example.com",
            subject="Invoice attached",
            body_text="Please find enclosed invoice",
            sent_at=timezone.now(),
            mailbox="inbox@example.com",
            attachments=[],
        )

    def test_parse_lightweight_flags_graph_has_attachments(self):
        raw = {
            "id": "graph-msg-2",
            "from": {"emailAddress": {"address": "a@b.com"}},
            "toRecipients": [],
            "subject": "Test",
            "body": {"content": "Hello"},
            "receivedDateTime": "2026-06-18T10:00:00Z",
            "hasAttachments": True,
        }
        parsed = self.service.parse_payload_lightweight(raw, folder="Inbox")
        self.assertTrue(parsed["_graph_has_attachments"])
        self.assertEqual(parsed["attachments"], [])

    def test_sync_attachments_persists_metadata_and_storage_key(self):
        from unittest.mock import MagicMock, patch

        mock_upload = patch(
            "apps.email_sync.services.attachment_service.upload_attachment_to_s3",
            return_value=(
                "https://test-bucket.s3.ap-south-1.amazonaws.com/attachments/2026/06/18/abc_invoice.pdf"
            ),
        )
        pdf_bytes = b"%PDF-1.4 test"
        self.service.client = MagicMock()
        self.service.client.list_message_attachments.return_value = [
            {
                "@odata.type": "#microsoft.graph.fileAttachment",
                "id": "att-pdf",
                "name": "invoice.pdf",
                "size": len(pdf_bytes),
                "contentType": "application/pdf",
                "isInline": False,
            }
        ]
        self.service.client.fetch_single_attachment_bytes.return_value = pdf_bytes

        with mock_upload as upload_fn:
            ok = self.service._sync_attachments_for_email_log(self.email_log)
            self.assertTrue(ok)
            upload_fn.assert_called_once()

        self.email_log.refresh_from_db()
        self.assertEqual(len(self.email_log.attachments), 1)
        self.assertEqual(self.email_log.attachments[0]["id"], "att-pdf")
        self.assertEqual(
            self.email_log.attachments[0]["stored_path"],
            "attachments/2026/06/18/abc_invoice.pdf",
        )

    def test_enrich_after_bulk_only_for_has_attachments_flag(self):
        from unittest.mock import MagicMock, patch

        self.service.client = MagicMock()
        self.service.client.list_message_attachments.return_value = [
            {
                "@odata.type": "#microsoft.graph.fileAttachment",
                "id": "att-pdf",
                "name": "invoice.pdf",
                "size": 10,
                "contentType": "application/pdf",
                "isInline": False,
            }
        ]
        self.service.client.fetch_single_attachment_bytes.return_value = b"pdf-bytes"

        parsed_batch = [
            {"message_id": "graph-msg-1", "_graph_has_attachments": True},
            {"message_id": "graph-msg-no-att", "_graph_has_attachments": False},
        ]
        EmailLog.objects.create(
            user=self.user,
            provider=self.EmailProviderChoice.OUTLOOK,
            message_id="graph-msg-no-att",
            sender="x@y.com",
            recipient="z@y.com",
            subject="No files",
            body_text="plain",
            sent_at=timezone.now(),
            mailbox="inbox@example.com",
            attachments=[],
        )

        with patch(
            "apps.email_sync.services.attachment_service.upload_attachment_to_s3",
            return_value="https://bucket.s3.amazonaws.com/attachments/file.pdf",
        ):
            self.service._enrich_attachments_after_bulk(parsed_batch, MagicMock())

        self.email_log.refresh_from_db()
        self.assertEqual(len(self.email_log.attachments), 1)
        no_att = EmailLog.objects.get(message_id="graph-msg-no-att")
        self.assertEqual(no_att.attachments, [])
        self.service.client.list_message_attachments.assert_called_once_with("graph-msg-1")


class BulkEmailApiTests(TestCase):
    def setUp(self):
        from django.contrib.auth import get_user_model
        from unittest.mock import patch

        from apps.candidates.models import Candidate

        self.User = get_user_model()
        self.user = self.User.objects.create_user(email="bulk-email@example.com", password="x")
        self.other = self.User.objects.create_user(email="other-bulk@example.com", password="x")
        self.candidate_ready = Candidate.objects.create(
            user=self.user,
            full_name="Ready Candidate",
            primary_email="ready@example.com",
        )
        self.candidate_missing = Candidate.objects.create(
            user=self.user,
            full_name="Missing Email",
            primary_email="",
        )
        self.foreign_candidate = Candidate.objects.create(
            user=self.other,
            full_name="Foreign",
            primary_email="foreign@example.com",
        )
        self.send_patcher = patch(
            "apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate",
            side_effect=self._fake_send,
        )
        self.mock_send = self.send_patcher.start()

    def tearDown(self):
        self.send_patcher.stop()

    def _fake_send(self, **kwargs):
        from core.enums import EmailProviderChoice, DirectionChoice

        candidate = kwargs["candidate"]
        return EmailLog.objects.create(
            user=self.user,
            candidate=candidate,
            provider=EmailProviderChoice.OUTLOOK,
            message_id=f"bulk-test-{candidate.pk}",
            sender="shared@example.com",
            recipient=kwargs.get("to_addresses", ["x@y.com"])[0],
            subject=kwargs.get("subject", "Subject"),
            body_text=kwargs.get("body_html", ""),
            sent_at=timezone.now(),
            mailbox="shared@example.com",
            direction=DirectionChoice.OUTBOUND,
        )

    def _payload(self, **overrides):
        base = {
            "subject": "Hello {{candidate_name}}",
            "body_html": "<p>Hi {{candidate_name}}</p>",
            "merge_mode": "selected_coordinator",
            "merge_coordinator_id": self.user.pk,
            "attachment_types": [],
            "request_key": "req-1",
            "recipients": [
                {"candidate_id": self.candidate_ready.pk, "coordinator_id": None},
                {"candidate_id": self.candidate_missing.pk, "coordinator_id": None},
            ],
        }
        base.update(overrides)
        return base

    def test_create_batch_skips_missing_email_and_sends_ready(self):
        from rest_framework.test import APIClient

        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.post("/emails/bulk-email/send/", self._payload(), format="json")
        self.assertEqual(response.status_code, 201, response.data)
        batch_id = response.data["data"]["batch_id"]
        from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor

        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch_id, limit=10)
        detail = client.get(f"/emails/bulk-email/batches/{batch_id}/")
        self.assertEqual(detail.status_code, 200)
        data = detail.data["data"]
        self.assertEqual(data["sent_count"], 1)
        self.assertEqual(data["skipped_count"], 1)
        self.assertEqual(data["status"], "partial")
        self.mock_send.assert_called_once()

    def test_request_key_is_idempotent(self):
        from rest_framework.test import APIClient

        client = APIClient()
        client.force_authenticate(user=self.user)
        payload = self._payload(request_key="same-key", recipients=[{"candidate_id": self.candidate_ready.pk}])
        first = client.post("/emails/bulk-email/send/", payload, format="json")
        second = client.post("/emails/bulk-email/send/", payload, format="json")
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 201)
        self.assertEqual(first.data["data"]["batch_id"], second.data["data"]["batch_id"])

    def test_foreign_candidate_rejected(self):
        from rest_framework.test import APIClient

        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.post(
            "/emails/bulk-email/send/",
            self._payload(recipients=[{"candidate_id": self.foreign_candidate.pk}]),
            format="json",
        )
        self.assertEqual(response.status_code, 403)

    def test_merge_service_replaces_tags(self):
        from apps.email_sync.services.bulk_email_merge_service import apply_merge_tags, build_merge_context

        context = build_merge_context(candidate=self.candidate_ready, job=None, coordinator=None)
        merged = apply_merge_tags("Hi {{candidate_name}} from {{recruiter_name}}", context)
        self.assertIn("Ready Candidate", merged)
        self.assertIn("Recruitment Team", merged)

    def test_config_endpoint_returns_sender_email(self):
        from rest_framework.test import APIClient

        with self.settings(OUTLOOK_MAILBOX="info@tech-beam.com"):
            client = APIClient()
            client.force_authenticate(user=self.user)
            response = client.get("/emails/bulk-email/config/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["data"]["sender_email"], "info@tech-beam.com")


class BulkEmailRegressionTests(TestCase):
    def setUp(self):
        from django.contrib.auth import get_user_model
        from unittest.mock import patch
        from phonenumber_field.phonenumber import PhoneNumber

        from apps.candidates.models import Candidate
        from apps.email_sync.services.bulk_email_batch_service import BulkEmailBatchService

        self.User = get_user_model()
        self.user = self.User.objects.create_user(email="bulk-regression@example.com", password="x")
        self.candidate_with_phone = Candidate.objects.create(
            user=self.user,
            full_name="Phone Candidate",
            primary_email="phone.candidate@example.com",
            phone=PhoneNumber.from_string("+911234567890", region="IN"),
        )
        self.candidate_fail = Candidate.objects.create(
            user=self.user,
            full_name="Fail Candidate",
            primary_email="fail.candidate@example.com",
        )
        self.candidate_ok = Candidate.objects.create(
            user=self.user,
            full_name="Ok Candidate",
            primary_email="ok.candidate@example.com",
        )
        self.send_patcher = patch(
            "apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate",
            side_effect=self._fake_send,
        )
        self.mock_send = self.send_patcher.start()
        self.BatchService = BulkEmailBatchService

    def tearDown(self):
        self.send_patcher.stop()

    def _fake_send(self, **kwargs):
        from core.enums import EmailProviderChoice, DirectionChoice

        candidate = kwargs["candidate"]
        if candidate.primary_email == "fail.candidate@example.com":
            raise RuntimeError("Simulated Graph failure")
        return EmailLog.objects.create(
            user=self.user,
            candidate=candidate,
            provider=EmailProviderChoice.OUTLOOK,
            message_id=f"bulk-regression-{candidate.pk}-{timezone.now().timestamp()}",
            sender="info@tech-beam.com",
            recipient=kwargs.get("to_addresses", ["x@y.com"])[0],
            subject=kwargs.get("subject", "Subject"),
            body_text=kwargs.get("body_html", ""),
            sent_at=timezone.now(),
            mailbox="info@tech-beam.com",
            direction=DirectionChoice.OUTBOUND,
        )

    def test_merge_context_handles_phone_number_field(self):
        from apps.email_sync.services.bulk_email_merge_service import build_merge_context

        context = build_merge_context(
            candidate=self.candidate_with_phone,
            job=None,
            coordinator=None,
        )
        self.assertEqual(context["candidate_phone"], "+911234567890")
        self.assertEqual(context["candidate_name"], "Phone Candidate")

    def test_worker_continues_after_one_failed_recipient(self):
        from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor

        batch = self.BatchService.create_batch(
            user=self.user,
            subject="Hello {{candidate_name}}",
            body_html="<p>Hi {{candidate_name}}</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="regression-partial",
            recipients=[
                {"candidate_id": self.candidate_fail.pk},
                {"candidate_id": self.candidate_ok.pk},
            ],
        )
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch.pk, limit=10)
        batch.refresh_from_db()
        rows = list(batch.recipients.order_by("id"))
        self.assertEqual(batch.status, "partial")
        self.assertEqual(batch.sent_count, 1)
        self.assertEqual(batch.failed_count, 1)
        self.assertEqual(rows[0].status, "failed")
        self.assertEqual(rows[0].error_code, "UNKNOWN_ERROR")
        self.assertTrue(rows[0].error_message)
        self.assertNotIn("Traceback", rows[0].error_message)
        self.assertNotIn("Simulated", rows[0].error_message)
        self.assertEqual(rows[1].status, "sent")
        self.assertIsNotNone(rows[1].email_log_id)
        self.assertEqual(self.mock_send.call_count, 2)

    def test_phone_number_candidate_reaches_completed_with_graph_and_email_log(self):
        from rest_framework.test import APIClient
        from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor

        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.post(
            "/emails/bulk-email/send/",
            {
                "subject": "Hello {{candidate_name}}",
                "body_html": "<p>Phone: {{candidate_phone}}</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
                "attachment_types": [],
                "request_key": "regression-phone-complete",
                "recipients": [{"candidate_id": self.candidate_with_phone.pk}],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        batch_id = response.data["data"]["batch_id"]
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch_id, limit=10)

        detail = client.get(f"/emails/bulk-email/batches/{batch_id}/")
        self.assertEqual(detail.status_code, 200)
        data = detail.data["data"]
        self.assertEqual(data["status"], "completed")
        self.assertEqual(data["sent_count"], 1)
        self.assertEqual(data["recipients"][0]["status"], "sent")
        self.assertIsNotNone(data["recipients"][0]["email_log_id"])
        self.mock_send.assert_called_once()
        self.assertTrue(
            EmailLog.objects.filter(candidate_id=self.candidate_with_phone.pk).exists()
        )

    def test_recover_stale_sending_marks_failed_and_completes_batch(self):
        from apps.email_sync.models import BulkEmailBatch, BulkEmailRecipient
        from apps.email_sync.choices import BulkEmailRecipientStatus, BulkEmailBatchStatus

        batch = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Test",
            body_html_template="<p>Test</p>",
            status=BulkEmailBatchStatus.PROCESSING,
            request_key="stale-recovery",
            total_count=1,
            started_at=timezone.now(),
        )
        BulkEmailRecipient.objects.create(
            batch=batch,
            candidate=self.candidate_ok,
            resolved_to_email="ok.candidate@example.com",
            resolved_from_mailbox="info@tech-beam.com",
            status=BulkEmailRecipientStatus.SENDING,
            attempts=1,
        )
        recovered = self.BatchService.recover_stale_sending_recipients(
            batch_id=batch.pk,
            force=True,
        )
        self.assertEqual(recovered, 1)
        batch.refresh_from_db()
        recipient = batch.recipients.get()
        self.assertEqual(recipient.status, "failed")
        self.assertEqual(recipient.error_code, "UNKNOWN_ERROR")
        self.assertTrue(recipient.error_message)
        self.assertEqual(batch.status, "failed")

    def test_polling_returns_terminal_status_after_processing(self):
        from rest_framework.test import APIClient
        from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor

        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.post(
            "/emails/bulk-email/send/",
            {
                "subject": "Terminal {{candidate_name}}",
                "body_html": "<p>Done</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
                "attachment_types": [],
                "request_key": "terminal-poll",
                "recipients": [{"candidate_id": self.candidate_ok.pk}],
            },
            format="json",
        )
        batch_id = response.data["data"]["batch_id"]
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch_id)
        detail = client.get(f"/emails/bulk-email/batches/{batch_id}/")
        self.assertIn(detail.data["data"]["status"], {"completed", "partial", "failed", "cancelled"})

    def test_batch_detail_includes_structured_recipient_errors(self):
        from rest_framework.test import APIClient
        from apps.email_sync.choices import BulkEmailErrorCode
        from apps.email_sync.providers.outlook_client import OutlookGraphAPIError
        from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor

        self.mock_send.side_effect = OutlookGraphAPIError("Microsoft Graph API error 503: Service unavailable")

        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.post(
            "/emails/bulk-email/send/",
            {
                "subject": "Structured error",
                "body_html": "<p>Hi</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
                "attachment_types": [],
                "request_key": "structured-errors",
                "recipients": [{"candidate_id": self.candidate_fail.pk}],
            },
            format="json",
        )
        batch_id = response.data["data"]["batch_id"]
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch_id)
        detail = client.get(f"/emails/bulk-email/batches/{batch_id}/")
        recipient = detail.data["data"]["recipients"][0]
        self.assertEqual(recipient["status"], "failed")
        self.assertEqual(recipient["error_code"], BulkEmailErrorCode.GRAPH_TIMEOUT)
        self.assertEqual(recipient["candidate_name"], "Fail Candidate")
        self.assertNotIn("503", recipient["error_message"])

    def test_retry_failed_recipients_requeues_only_failed(self):
        from rest_framework.test import APIClient
        from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor

        batch = self.BatchService.create_batch(
            user=self.user,
            subject="Retry test",
            body_html="<p>Hi</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="retry-failed",
            recipients=[
                {"candidate_id": self.candidate_fail.pk},
                {"candidate_id": self.candidate_ok.pk},
            ],
        )
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch.pk, limit=10)
        batch.refresh_from_db()
        self.assertEqual(batch.failed_count, 1)
        self.assertEqual(batch.sent_count, 1)

        client = APIClient()
        client.force_authenticate(user=self.user)
        retry = client.post(f"/emails/bulk-email/batches/{batch.pk}/retry/")
        self.assertEqual(retry.status_code, 200)

        def always_succeed(**kwargs):
            from core.enums import EmailProviderChoice, DirectionChoice

            candidate = kwargs["candidate"]
            return EmailLog.objects.create(
                user=self.user,
                candidate=candidate,
                provider=EmailProviderChoice.OUTLOOK,
                message_id=f"bulk-retry-{candidate.pk}",
                sender="info@tech-beam.com",
                recipient=kwargs.get("to_addresses", ["x@y.com"])[0],
                subject=kwargs.get("subject", "Subject"),
                body_text=kwargs.get("body_html", ""),
                sent_at=timezone.now(),
                mailbox="info@tech-beam.com",
                direction=DirectionChoice.OUTBOUND,
            )

        self.mock_send.side_effect = always_succeed
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch.pk, limit=10)
        batch.refresh_from_db()
        self.assertEqual(batch.sent_count, 2)
        self.assertEqual(batch.failed_count, 0)
        sent_rows = batch.recipients.filter(status="sent").count()
        self.assertEqual(sent_rows, 2)
