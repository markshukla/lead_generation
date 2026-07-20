from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.db import IntegrityError
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.candidates.models import Candidate
from apps.email_sync.choices import BulkEmailBatchStatus, BulkEmailErrorCode, BulkEmailRecipientStatus
from apps.email_sync.models import BulkEmailBatch, BulkEmailRecipient, EmailLog
from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor
from apps.email_sync.services.bulk_email_batch_service import BulkEmailBatchService
from apps.email_sync.services.outlook_mail_sender import OutlookMailSender
from apps.email_sync.throttles import BulkEmailSendThrottle
from apps.jobs.models import JobDescription
from apps.leads.models import Lead
from core.enums import DirectionChoice, EmailProviderChoice


class BulkEmailHardeningTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(email="hardening@example.com", password="x")
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Alice <b>Unsafe</b>",
            primary_email="alice@example.com",
        )

    def _payload(self, **overrides):
        payload = {
            "subject": "Hello {{candidate_name}}",
            "body_html": "<p>Hi {{candidate_name}}</p>",
            "merge_mode": "selected_coordinator",
            "merge_coordinator_id": self.user.pk,
            "attachment_types": [],
            "request_key": "hardening-key",
            "recipients": [{"candidate_id": self.candidate.pk}],
        }
        payload.update(overrides)
        return payload

    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_duplicate_candidate_validation_returns_400(self, kickoff_mock):
        response = self.client.post(
            "/emails/bulk-email/send/",
            self._payload(
                recipients=[
                    {"candidate_id": self.candidate.pk},
                    {"candidate_id": self.candidate.pk},
                ]
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("Duplicate candidate_id", str(response.data["error"]["message"]))
        kickoff_mock.assert_not_called()

    def test_preview_endpoint_uses_server_merge_and_sanitization(self):
        response = self.client.post(
            "/emails/bulk-email/preview/",
            {
                "candidate_id": self.candidate.pk,
                "subject": "Hello {{candidate_name}}",
                "body_html": (
                    "<p>Hi {{candidate_name}}</p>"
                    "<script>alert('xss')</script>"
                    '<a href="javascript:alert(1)">bad</a>'
                ),
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        body_html = response.data["data"]["body_html"]
        self.assertIn("Alice &lt;b&gt;Unsafe&lt;/b&gt;", body_html)
        self.assertNotIn("<script", body_html)
        self.assertNotIn("javascript:", body_html)

    def test_refresh_counts_preserves_cancelled_status(self):
        batch = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Subject",
            body_html_template="<p>Body</p>",
            status=BulkEmailBatchStatus.CANCELLED,
            request_key="cancelled-forever",
            finished_at=timezone.now(),
        )
        BulkEmailRecipient.objects.create(
            batch=batch,
            candidate=self.candidate,
            resolved_to_email="alice@example.com",
            resolved_from_mailbox="shared@example.com",
            status=BulkEmailRecipientStatus.SKIPPED,
        )
        BulkEmailBatchService.refresh_counts(batch_id=batch.pk)
        batch.refresh_from_db()
        self.assertEqual(batch.status, BulkEmailBatchStatus.CANCELLED)

    def test_retry_rejects_failed_rows_with_existing_email_log(self):
        email_log = EmailLog.objects.create(
            user=self.user,
            candidate=self.candidate,
            provider=EmailProviderChoice.OUTLOOK,
            direction=DirectionChoice.OUTBOUND,
            message_id="uncertain-send-1",
            sender="shared@example.com",
            recipient="alice@example.com",
            subject="Subject",
            body_text="Body",
            sent_at=timezone.now(),
            mailbox="shared@example.com",
            metadata={"bulk_email_dispatch_state": "pre_send"},
        )
        batch = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Subject",
            body_html_template="<p>Body</p>",
            status=BulkEmailBatchStatus.FAILED,
            request_key="retry-safe",
        )
        BulkEmailRecipient.objects.create(
            batch=batch,
            candidate=self.candidate,
            resolved_to_email="alice@example.com",
            resolved_from_mailbox="shared@example.com",
            status=BulkEmailRecipientStatus.FAILED,
            email_log=email_log,
            error_code="UNKNOWN_ERROR",
            error_message="Delivery could not be confirmed.",
        )
        response = self.client.post(f"/emails/bulk-email/batches/{batch.pk}/retry/")
        self.assertEqual(response.status_code, 400)
        self.assertIn("retryable", str(response.data["error"]["message"]))

    def test_recover_stale_sending_with_accepted_email_log_marks_sent(self):
        email_log = EmailLog.objects.create(
            user=self.user,
            candidate=self.candidate,
            provider=EmailProviderChoice.OUTLOOK,
            direction=DirectionChoice.OUTBOUND,
            message_id="accepted-send-1",
            sender="shared@example.com",
            recipient="alice@example.com",
            subject="Subject",
            body_text="Body",
            sent_at=timezone.now(),
            mailbox="shared@example.com",
            metadata={"bulk_email_dispatch_state": "accepted"},
        )
        batch = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Subject",
            body_html_template="<p>Body</p>",
            status=BulkEmailBatchStatus.PROCESSING,
            request_key="stale-accepted",
        )
        recipient = BulkEmailRecipient.objects.create(
            batch=batch,
            candidate=self.candidate,
            resolved_to_email="alice@example.com",
            resolved_from_mailbox="shared@example.com",
            status=BulkEmailRecipientStatus.SENDING,
            email_log=email_log,
        )
        recovered = BulkEmailBatchService.recover_stale_sending_recipients(batch_id=batch.pk, force=True)
        self.assertEqual(recovered, 1)
        recipient.refresh_from_db()
        self.assertEqual(recipient.status, BulkEmailRecipientStatus.SENT)
        self.assertIsNotNone(recipient.sent_at)

    def test_create_batch_handles_request_key_integrity_race(self):
        existing = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Subject",
            body_html_template="<p>Body</p>",
            status=BulkEmailBatchStatus.QUEUED,
            request_key="race-key",
        )
        with patch.object(
            BulkEmailBatchService,
            "get_existing_batch",
            side_effect=[None, existing],
        ), patch(
            "apps.email_sync.services.bulk_email_batch_service.BulkEmailBatch.objects.create",
            side_effect=IntegrityError("duplicate key value violates unique constraint"),
        ):
            batch = BulkEmailBatchService.create_batch(
                user=self.user,
                subject="Subject",
                body_html="<p>Body</p>",
                merge_mode="selected_coordinator",
                merge_coordinator_id=self.user.pk,
                attachment_types=[],
                request_key="race-key",
                recipients=[{"candidate_id": self.candidate.pk}],
            )
        self.assertEqual(batch.pk, existing.pk)

    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_subject_header_injection_is_sanitized(self, kickoff_mock):
        response = self.client.post(
            "/emails/bulk-email/send/",
            self._payload(subject="Hello\r\nBcc: evil@example.com"),
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        batch = BulkEmailBatch.objects.get(pk=response.data["data"]["batch_id"])
        self.assertNotIn("\r", batch.subject_template)
        self.assertNotIn("\n", batch.subject_template)
        kickoff_mock.assert_called_once()

    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_unknown_merge_tags_rejected(self, kickoff_mock):
        response = self.client.post(
            "/emails/bulk-email/send/",
            self._payload(body_html="<p>Hi {{unknown_tag}}</p>"),
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("Unsupported merge tag", str(response.data["error"]["message"]))
        kickoff_mock.assert_not_called()

    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_cancel_batch_marks_cancelled_and_skips_queued(self, kickoff_mock):
        response = self.client.post(
            "/emails/bulk-email/send/",
            self._payload(request_key="cancel-flow"),
            format="json",
        )
        batch_id = response.data["data"]["batch_id"]
        cancel = self.client.post(f"/emails/bulk-email/batches/{batch_id}/cancel/")
        self.assertEqual(cancel.status_code, 200)
        data = cancel.data["data"]
        self.assertEqual(data["status"], BulkEmailBatchStatus.CANCELLED)
        recipient = BulkEmailRecipient.objects.get(batch_id=batch_id)
        self.assertEqual(recipient.status, BulkEmailRecipientStatus.SKIPPED)

    @patch("apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate")
    def test_cancel_before_processor_starts_blocks_graph_send(self, send_mock):
        batch = BulkEmailBatchService.create_batch(
            user=self.user,
            subject="Cancel before start",
            body_html="<p>Hi</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="cancel-before-start",
            recipients=[{"candidate_id": self.candidate.pk}],
        )
        BulkEmailBatchService.cancel_batch(batch=batch, user=self.user)

        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch.pk, limit=5)
        recipient = batch.recipients.get()
        recipient.refresh_from_db()
        self.assertEqual(recipient.status, BulkEmailRecipientStatus.SKIPPED)
        self.assertEqual(BulkEmailBatch.objects.get(pk=batch.pk).status, BulkEmailBatchStatus.CANCELLED)
        send_mock.assert_not_called()

    @patch("apps.email_sync.services.bulk_email_batch_processor.load_attachments_for_recipient")
    @patch("apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate")
    def test_cancel_after_recipient_claimed_blocks_graph_send(self, send_mock, attachments_mock):
        batch = BulkEmailBatchService.create_batch(
            user=self.user,
            subject="Cancel after claim",
            body_html="<p>Hi</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="cancel-after-claim",
            recipients=[{"candidate_id": self.candidate.pk}],
        )

        def _cancel_after_claim(**kwargs):
            BulkEmailBatchService.cancel_batch(batch=batch, user=self.user)
            return ([], None)

        attachments_mock.side_effect = _cancel_after_claim

        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch.pk, limit=5)
        recipient = batch.recipients.get()
        recipient.refresh_from_db()
        self.assertEqual(recipient.status, BulkEmailRecipientStatus.SKIPPED)
        self.assertEqual(BulkEmailBatch.objects.get(pk=batch.pk).status, BulkEmailBatchStatus.CANCELLED)
        send_mock.assert_not_called()

    @patch("apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate")
    def test_cancel_during_processing_blocks_graph_send(self, send_mock):
        batch = BulkEmailBatchService.create_batch(
            user=self.user,
            subject="Cancel during processing",
            body_html="<p>Hi</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="cancel-during-processing",
            recipients=[{"candidate_id": self.candidate.pk}],
        )
        original_create = BulkEmailBatchProcessor._create_pending_email_log

        def _cancel_during_pending_log(processor, **kwargs):
            pending = original_create(processor, **kwargs)
            BulkEmailBatchService.cancel_batch(batch=batch, user=self.user)
            return pending

        with patch.object(BulkEmailBatchProcessor, "_create_pending_email_log", _cancel_during_pending_log):
            BulkEmailBatchProcessor(user=self.user).process(batch_id=batch.pk, limit=5)

        recipient = batch.recipients.get()
        recipient.refresh_from_db()
        self.assertEqual(recipient.status, BulkEmailRecipientStatus.SKIPPED)
        self.assertIsNone(recipient.email_log_id)
        self.assertEqual(BulkEmailBatch.objects.get(pk=batch.pk).status, BulkEmailBatchStatus.CANCELLED)
        send_mock.assert_not_called()

    @patch("apps.email_sync.services.bulk_email_batch_processor.load_attachments_for_recipient")
    @patch("apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate")
    def test_cancel_marks_remaining_queued_recipients_skipped(self, send_mock, attachments_mock):
        second = Candidate.objects.create(
            user=self.user,
            full_name="Second Cancel Candidate",
            primary_email="second-cancel@example.com",
        )
        batch = BulkEmailBatchService.create_batch(
            user=self.user,
            subject="Cancel queued recipients",
            body_html="<p>Hi</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="cancel-remaining-queued",
            recipients=[
                {"candidate_id": self.candidate.pk},
                {"candidate_id": second.pk},
            ],
        )

        def _cancel_batch_once(**kwargs):
            BulkEmailBatchService.cancel_batch(batch=batch, user=self.user)
            return ([], None)

        attachments_mock.side_effect = _cancel_batch_once
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch.pk, limit=5)

        statuses = list(batch.recipients.order_by("id").values_list("status", flat=True))
        self.assertEqual(statuses, [BulkEmailRecipientStatus.SKIPPED, BulkEmailRecipientStatus.SKIPPED])
        send_mock.assert_not_called()

    def test_foreign_user_cannot_access_batch_detail(self):
        other = get_user_model().objects.create_user(email="other-hardening@example.com", password="x")
        batch = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Subject",
            body_html_template="<p>Body</p>",
            status=BulkEmailBatchStatus.QUEUED,
            request_key="ownership",
        )
        other_client = APIClient()
        other_client.force_authenticate(user=other)
        response = other_client.get(f"/emails/bulk-email/batches/{batch.pk}/")
        self.assertEqual(response.status_code, 404)

    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_foreign_job_id_rejected_on_send(self, kickoff_mock):
        other = get_user_model().objects.create_user(email="job-owner@example.com", password="x")
        foreign_lead = Lead.objects.create(
            owner=other,
            first_name="Foreign",
            last_name="Lead",
            email="foreign.lead@example.com",
            company_name="Foreign Co",
        )
        foreign_job = JobDescription.objects.create(
            lead=foreign_lead,
            owner=other,
            industry_designation="Secret Role",
        )
        response = self.client.post(
            "/emails/bulk-email/send/",
            self._payload(job_id=foreign_job.pk, request_key="foreign-job"),
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("job_id is invalid", str(response.data["error"]["message"]))
        kickoff_mock.assert_not_called()

    def test_preview_rejects_foreign_job_id(self):
        other = get_user_model().objects.create_user(email="preview-job-owner@example.com", password="x")
        foreign_lead = Lead.objects.create(
            owner=other,
            first_name="Preview",
            last_name="Lead",
            email="preview.lead@example.com",
            company_name="Preview Co",
        )
        foreign_job = JobDescription.objects.create(
            lead=foreign_lead,
            owner=other,
            industry_designation="Hidden Role",
        )
        response = self.client.post(
            "/emails/bulk-email/preview/",
            {
                "candidate_id": self.candidate.pk,
                "job_id": foreign_job.pk,
                "subject": "Preview",
                "body_html": "<p>Hi</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("job_id is invalid", str(response.data["error"]["message"]))

    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_send_rate_limit_returns_429(self, kickoff_mock):
        with patch.object(BulkEmailSendThrottle, "get_rate", return_value="1/minute"):
            first = self.client.post(
                "/emails/bulk-email/send/",
                self._payload(request_key="rate-1"),
                format="json",
            )
            second = self.client.post(
                "/emails/bulk-email/send/",
                self._payload(request_key="rate-2"),
                format="json",
            )
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 429)

    @patch("apps.email_sync.services.bulk_email_batch_processor.load_attachments_for_recipient")
    @patch("apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate")
    def test_attachment_too_large_skips_recipient(self, send_mock, attachments_mock):
        attachments_mock.return_value = ([], "ATTACHMENT_TOO_LARGE")
        batch = BulkEmailBatchService.create_batch(
            user=self.user,
            subject="Attachment test",
            body_html="<p>Hi</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=["resume"],
            request_key="attachment-too-large",
            recipients=[{"candidate_id": self.candidate.pk}],
        )
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch.pk, limit=5)
        recipient = batch.recipients.get()
        self.assertEqual(recipient.status, BulkEmailRecipientStatus.SKIPPED)
        self.assertEqual(recipient.error_code, BulkEmailErrorCode.ATTACHMENT_TOO_LARGE)
        send_mock.assert_not_called()

    @patch("apps.email_sync.services.bulk_email_batch_processor.load_attachments_for_recipient")
    @patch("apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate")
    def test_attachment_unavailable_fails_recipient_without_email_log(self, send_mock, attachments_mock):
        attachments_mock.return_value = ([], "ATTACHMENT_UNAVAILABLE")
        batch = BulkEmailBatchService.create_batch(
            user=self.user,
            subject="Attachment unavailable",
            body_html="<p>Hi</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="attachment-unavailable",
            recipients=[{"candidate_id": self.candidate.pk}],
        )
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch.pk, limit=5)
        recipient = batch.recipients.get()
        self.assertEqual(recipient.status, BulkEmailRecipientStatus.FAILED)
        self.assertEqual(recipient.error_code, BulkEmailErrorCode.ATTACHMENT_UNAVAILABLE)
        self.assertIsNone(recipient.email_log_id)
        send_mock.assert_not_called()

    @patch("apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate")
    def test_graph_correlation_ids_persisted_on_send(self, send_mock):
        from core.enums import EmailProviderChoice, DirectionChoice

        def _accept_send(**kwargs):
            existing = kwargs.get("existing_email_log")
            existing.metadata = {
                **(existing.metadata or {}),
                "bulk_email_dispatch_state": "accepted",
                "bulk_email_graph_request_id": "graph-req-abc",
            }
            existing.save(update_fields=["metadata", "updated_at"])
            return existing

        send_mock.side_effect = _accept_send
        batch = BulkEmailBatchService.create_batch(
            user=self.user,
            subject="Graph correlation",
            body_html="<p>Hi</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="graph-correlation",
            recipients=[{"candidate_id": self.candidate.pk}],
        )
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch.pk, limit=5)
        recipient = batch.recipients.get()
        self.assertEqual(recipient.status, BulkEmailRecipientStatus.SENT)
        recipient.email_log.refresh_from_db()
        self.assertEqual(
            recipient.email_log.metadata.get("bulk_email_graph_request_id"),
            "graph-req-abc",
        )

    @patch("apps.email_sync.services.outlook_mail_sender.ThreadResolver")
    def test_outlook_sender_stores_graph_request_id_from_response(self, thread_resolver_cls):
        thread_resolver_cls.return_value.resolve_or_create_thread.return_value = None
        mock_client = MagicMock()
        mock_response = MagicMock()
        mock_response.headers = {"request-id": "graph-req-direct"}
        mock_client.send_mail.return_value = mock_response
        mock_client.mailbox = "shared@example.com"

        sender = OutlookMailSender(user=self.user, client=mock_client)
        email_log = sender.send_new_to_candidate(
            candidate=self.candidate,
            subject="Direct graph test",
            body_html="<p>Hi</p>",
            to_addresses=["alice@example.com"],
        )
        self.assertEqual(email_log.metadata.get("bulk_email_graph_request_id"), "graph-req-direct")
        self.assertEqual(email_log.metadata.get("bulk_email_dispatch_state"), "accepted")

    @patch("apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate")
    def test_retry_does_not_resend_already_logged_failure(self, send_mock):
        email_log = EmailLog.objects.create(
            user=self.user,
            candidate=self.candidate,
            provider=EmailProviderChoice.OUTLOOK,
            direction=DirectionChoice.OUTBOUND,
            message_id="already-sent-ish",
            sender="shared@example.com",
            recipient="alice@example.com",
            subject="Subject",
            body_text="Body",
            sent_at=timezone.now(),
            mailbox="shared@example.com",
            metadata={"bulk_email_dispatch_state": "accepted"},
        )
        batch = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Subject",
            body_html_template="<p>Body</p>",
            status=BulkEmailBatchStatus.FAILED,
            request_key="retry-no-dup",
        )
        BulkEmailRecipient.objects.create(
            batch=batch,
            candidate=self.candidate,
            resolved_to_email="alice@example.com",
            resolved_from_mailbox="shared@example.com",
            status=BulkEmailRecipientStatus.FAILED,
            email_log=email_log,
        )
        response = self.client.post(f"/emails/bulk-email/batches/{batch.pk}/retry/")
        self.assertEqual(response.status_code, 400)
        send_mock.assert_not_called()

    @patch("apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate")
    def test_retry_requeues_only_failed_without_email_log(self, send_mock):
        from core.enums import DirectionChoice

        def _fake_send(**kwargs):
            existing = kwargs.get("existing_email_log")
            if existing:
                existing.metadata = {
                    **(existing.metadata or {}),
                    "bulk_email_dispatch_state": "accepted",
                }
                existing.save(update_fields=["metadata", "updated_at"])
                return existing
            return EmailLog.objects.create(
                user=self.user,
                candidate=kwargs["candidate"],
                provider=EmailProviderChoice.OUTLOOK,
                direction=DirectionChoice.OUTBOUND,
                message_id="retry-success",
                sender="shared@example.com",
                recipient="alice@example.com",
                subject="Subject",
                body_text="Body",
                sent_at=timezone.now(),
                mailbox="shared@example.com",
            )

        send_mock.side_effect = _fake_send
        batch = BulkEmailBatchService.create_batch(
            user=self.user,
            subject="Retry",
            body_html="<p>Hi</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="retry-success",
            recipients=[{"candidate_id": self.candidate.pk}],
        )
        recipient = batch.recipients.get()
        recipient.status = BulkEmailRecipientStatus.FAILED
        recipient.error_code = BulkEmailErrorCode.GRAPH_TIMEOUT
        recipient.error_message = "Timeout"
        recipient.save(update_fields=["status", "error_code", "error_message", "updated_at"])
        batch.status = BulkEmailBatchStatus.FAILED
        batch.save(update_fields=["status", "updated_at"])

        retry = self.client.post(f"/emails/bulk-email/batches/{batch.pk}/retry/")
        self.assertEqual(retry.status_code, 200)
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch.pk, limit=5)
        recipient.refresh_from_db()
        self.assertEqual(recipient.status, BulkEmailRecipientStatus.SENT)
        send_mock.assert_called_once()

    @override_settings(BULK_EMAIL_STALE_SENDING_SECONDS=30)
    def test_stale_timeout_reads_settings_override(self):
        batch = BulkEmailBatch.objects.create(
            created_by=self.user,
            subject_template="Subject",
            body_html_template="<p>Body</p>",
            status=BulkEmailBatchStatus.PROCESSING,
            request_key="stale-settings",
        )
        recipient = BulkEmailRecipient.objects.create(
            batch=batch,
            candidate=self.candidate,
            resolved_to_email="alice@example.com",
            resolved_from_mailbox="shared@example.com",
            status=BulkEmailRecipientStatus.SENDING,
        )
        BulkEmailRecipient.objects.filter(pk=recipient.pk).update(
            updated_at=timezone.now() - timezone.timedelta(seconds=120),
        )

        recovered = BulkEmailBatchService.recover_stale_sending_recipients(batch_id=batch.pk)
        self.assertEqual(recovered, 1)
        recipient.refresh_from_db()
        self.assertEqual(recipient.status, BulkEmailRecipientStatus.FAILED)
