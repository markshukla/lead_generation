"""Tests for bulk email joining-date validation."""

from __future__ import annotations

from datetime import date, timedelta
from types import SimpleNamespace
from unittest.mock import patch

from django.core.exceptions import ValidationError
from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from apps.email_sync.services import bulk_email_joining_validation as joining_validation


def _candidate(*, pk: int, full_name: str, expected_joining: date | None) -> SimpleNamespace:
    return SimpleNamespace(pk=pk, full_name=full_name, expected_joining=expected_joining)


class BulkEmailJoiningValidationTests(SimpleTestCase):
    def setUp(self):
        self.today = timezone.localdate()
        self.yesterday = self.today - timedelta(days=1)
        self.tomorrow = self.today + timedelta(days=1)

    def test_unrelated_date_does_not_trigger_validation(self):
        body = "<p>Company was founded on 27/5/2010.</p>"
        joining_validation.validate_bulk_email_joining_requirements(
            subject_template="Hello",
            body_html_template=body,
            candidates=[_candidate(pk=1, full_name="Ada", expected_joining=self.yesterday)],
        )

    def test_literal_past_joining_date_blocks(self):
        body = f"<p>Expected joining: {self.yesterday.day}/{self.yesterday.month}/{self.yesterday.year}</p>"
        with self.assertRaisesMessage(
            ValidationError,
            joining_validation.LITERAL_PAST_MESSAGE,
        ):
            joining_validation.validate_bulk_email_joining_requirements(
                subject_template="Offer",
                body_html_template=body,
                candidates=[],
            )

    def test_literal_today_and_future_allow(self):
        for label, value in (
            ("today", self.today),
            ("future", self.tomorrow),
        ):
            body = f"<p>Expected joining: {value.strftime('%d/%m/%Y')}</p>"
            with self.subTest(label=label):
                joining_validation.validate_bulk_email_joining_requirements(
                    subject_template="Offer",
                    body_html_template=body,
                    candidates=[],
                )

    def test_merge_tag_blocks_missing_expected_joining(self):
        with self.assertRaisesMessage(
            ValidationError,
            "Expected joining must be today or later for: Ada",
        ):
            joining_validation.validate_bulk_email_joining_requirements(
                subject_template="Offer",
                body_html_template="<p>Joining {{joining_date}}</p>",
                candidates=[_candidate(pk=1, full_name="Ada", expected_joining=None)],
            )

    def test_merge_tag_blocks_past_expected_joining(self):
        with self.assertRaisesMessage(
            ValidationError,
            "Expected joining must be today or later for: Bob",
        ):
            joining_validation.validate_bulk_email_joining_requirements(
                subject_template="Offer",
                body_html_template="<p>Joining {{joining_date}}</p>",
                candidates=[_candidate(pk=2, full_name="Bob", expected_joining=self.yesterday)],
            )

    def test_merge_tag_allows_today_and_future(self):
        for label, value in (("today", self.today), ("future", self.tomorrow)):
            with self.subTest(label=label):
                joining_validation.validate_bulk_email_joining_requirements(
                    subject_template="Offer",
                    body_html_template="<p>Joining {{joining_date}}</p>",
                    candidates=[_candidate(pk=3, full_name="Casey", expected_joining=value)],
                )

    def test_merge_tag_lists_only_invalid_recipients(self):
        with self.assertRaisesMessage(
            ValidationError,
            "Expected joining must be today or later for: Bob, Dana",
        ):
            joining_validation.validate_bulk_email_joining_requirements(
                subject_template="Offer",
                body_html_template="<p>{{joining_date}}</p>",
                candidates=[
                    _candidate(pk=1, full_name="Ada", expected_joining=self.tomorrow),
                    _candidate(pk=2, full_name="Bob", expected_joining=None),
                    _candidate(pk=3, full_name="Dana", expected_joining=self.yesterday),
                ],
            )

    @patch("apps.candidates.candidate_validation.timezone.localdate")
    def test_supported_literal_formats(self, localdate_mock):
        localdate_mock.return_value = date(2026, 8, 17)
        samples = [
            "Expected Joining: 27/05/2026",
            "Expected joining date: 2026-05-27",
            "Joining date: May 27, 2026",
        ]
        for sample in samples:
            with self.subTest(sample=sample):
                with self.assertRaises(ValidationError):
                    joining_validation.validate_bulk_email_joining_requirements(
                        subject_template="Offer",
                        body_html_template=f"<p>{sample}</p>",
                        candidates=[],
                    )

    def test_malformed_contextual_literal_returns_validation_error(self):
        with self.assertRaisesMessage(ValidationError, "Enter a valid date."):
            joining_validation.validate_bulk_email_joining_requirements(
                subject_template="Offer",
                body_html_template="<p>Expected joining: 99/99/9999</p>",
                candidates=[],
            )


class BulkEmailJoiningValidationIntegrationTests(TestCase):
    def setUp(self):
        from django.contrib.auth import get_user_model
        from unittest.mock import patch

        from apps.candidates.models import Candidate

        self.User = get_user_model()
        self.user = self.User.objects.create_user(email="joining-validation@example.com", password="x")
        self.today = timezone.localdate()
        self.tomorrow = self.today + timedelta(days=1)
        self.yesterday = self.today - timedelta(days=1)
        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Joining Candidate",
            primary_email="joining.candidate@example.com",
            expected_joining=self.tomorrow,
        )
        self.send_patcher = patch(
            "apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate",
        )
        self.mock_send = self.send_patcher.start()

    def tearDown(self):
        self.send_patcher.stop()

    def test_create_batch_blocks_past_contextual_literal(self):
        from rest_framework.test import APIClient

        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.post(
            "/emails/bulk-email/send/",
            {
                "subject": "Offer",
                "body_html": f"<p>Expected joining: {self.yesterday.day}/{self.yesterday.month}/{self.yesterday.year}</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
                "attachment_types": [],
                "request_key": "joining-literal-block",
                "recipients": [{"candidate_id": self.candidate.pk}],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.mock_send.assert_not_called()

    def test_create_batch_blocks_missing_merge_tag_joining_date(self):
        from rest_framework.test import APIClient

        self.candidate.expected_joining = None
        self.candidate.save(update_fields=["expected_joining"])
        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.post(
            "/emails/bulk-email/send/",
            {
                "subject": "Offer",
                "body_html": "<p>Expected joining: {{joining_date}}</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
                "attachment_types": [],
                "request_key": "joining-merge-block",
                "recipients": [{"candidate_id": self.candidate.pk}],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.mock_send.assert_not_called()

    def test_process_blocks_after_candidate_joining_downgraded(self):
        from apps.email_sync.models import BulkEmailBatch, BulkEmailRecipient
        from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor
        from apps.email_sync.services.bulk_email_batch_service import BulkEmailBatchService
        from core.enums import DirectionChoice, EmailProviderChoice
        from apps.email_sync.models import EmailLog

        def fake_send(**kwargs):
            candidate = kwargs["candidate"]
            return EmailLog.objects.create(
                user=self.user,
                candidate=candidate,
                provider=EmailProviderChoice.OUTLOOK,
                message_id=f"joining-{candidate.pk}",
                sender="info@example.com",
                recipient=kwargs.get("to_addresses", ["x@y.com"])[0],
                subject=kwargs.get("subject", "Subject"),
                body_text=kwargs.get("body_html", ""),
                sent_at=timezone.now(),
                mailbox="info@example.com",
                direction=DirectionChoice.OUTBOUND,
            )

        self.mock_send.side_effect = fake_send
        batch = BulkEmailBatchService.create_batch(
            user=self.user,
            subject="Offer",
            body_html="<p>{{joining_date}}</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="joining-process-block",
            recipients=[{"candidate_id": self.candidate.pk}],
        )
        self.candidate.expected_joining = self.yesterday
        self.candidate.save(update_fields=["expected_joining"])

        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch.pk, limit=5)
        recipient = BulkEmailRecipient.objects.get(batch=batch, candidate=self.candidate)
        self.assertEqual(recipient.status, "failed")
        self.mock_send.assert_not_called()

    def test_retry_blocks_after_candidate_joining_downgraded(self):
        from rest_framework.test import APIClient
        from apps.email_sync.models import BulkEmailRecipient
        from apps.email_sync.services.bulk_email_batch_service import BulkEmailBatchService

        batch = BulkEmailBatchService.create_batch(
            user=self.user,
            subject="Offer",
            body_html="<p>{{joining_date}}</p>",
            merge_mode="selected_coordinator",
            merge_coordinator_id=self.user.pk,
            attachment_types=[],
            request_key="joining-retry-block",
            recipients=[{"candidate_id": self.candidate.pk}],
        )
        BulkEmailRecipient.objects.filter(batch=batch).update(
            status="failed",
            error_code="UNKNOWN_ERROR",
            error_message="Simulated failure",
        )
        self.candidate.expected_joining = self.yesterday
        self.candidate.save(update_fields=["expected_joining"])

        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.post(f"/emails/bulk-email/batches/{batch.pk}/retry/")
        self.assertEqual(response.status_code, 400)
        self.mock_send.assert_not_called()
