"""
Tests for bulk email CC/BCC support.
"""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.candidates.models import Candidate
from apps.email_sync.models import EmailLog
from apps.email_sync.services.bulk_email_address_list_service import normalize_bulk_email_address_list
from apps.email_sync.services.bulk_email_batch_processor import BulkEmailBatchProcessor
from apps.email_sync.services.outlook_mail_sender import _build_graph_message
from core.enums import DirectionChoice, EmailProviderChoice


class BulkEmailAddressListServiceTests(TestCase):
    def test_normalizes_and_deduplicates(self):
        result = normalize_bulk_email_address_list(
            [" Manager@Company.com ", "manager@company.com", "HR@Company.com"],
            field_name="cc_addresses",
            max_count=20,
        )
        self.assertEqual(result, ["manager@company.com", "hr@company.com"])

    def test_rejects_invalid_email(self):
        from django.core.exceptions import ValidationError

        with self.assertRaises(ValidationError):
            normalize_bulk_email_address_list(
                ["not-an-email"],
                field_name="cc_addresses",
                max_count=20,
            )

    @override_settings(EMAIL_MAX_CC_RECIPIENTS=2)
    def test_rejects_over_max(self):
        from django.core.exceptions import ValidationError

        with self.assertRaises(ValidationError):
            normalize_bulk_email_address_list(
                ["a@example.com", "b@example.com", "c@example.com"],
                field_name="cc_addresses",
                max_count=2,
            )


class BulkEmailCcBccGraphTests(TestCase):
    def test_build_graph_message_includes_cc_and_bcc(self):
        message = _build_graph_message(
            subject="Hello",
            body_html="<p>Hi</p>",
            body_text="",
            to_addresses=["candidate@example.com"],
            cc_addresses=["manager@company.com"],
            bcc_addresses=["audit@company.com"],
        )
        self.assertEqual(
            message["toRecipients"],
            [{"emailAddress": {"address": "candidate@example.com"}}],
        )
        self.assertEqual(
            message["ccRecipients"],
            [{"emailAddress": {"address": "manager@company.com"}}],
        )
        self.assertEqual(
            message["bccRecipients"],
            [{"emailAddress": {"address": "audit@company.com"}}],
        )


class BulkEmailCcBccApiTests(TestCase):
    def setUp(self):
        self.User = get_user_model()
        self.user = self.User.objects.create_user(email="cc-bcc@example.com", password="x")
        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Ready Candidate",
            primary_email="ready@example.com",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.send_patcher = patch(
            "apps.email_sync.services.outlook_mail_sender.OutlookMailSender.send_new_to_candidate",
            side_effect=self._fake_send,
        )
        self.mock_send = self.send_patcher.start()

    def tearDown(self):
        self.send_patcher.stop()

    def _fake_send(self, **kwargs):
        return EmailLog.objects.create(
            user=self.user,
            candidate=kwargs["candidate"],
            provider=EmailProviderChoice.OUTLOOK,
            message_id=f"bulk-cc-bcc-{kwargs['candidate'].pk}",
            sender="shared@example.com",
            recipient=",".join(kwargs.get("to_addresses") or []),
            cc=",".join(kwargs.get("cc_addresses") or []) or None,
            bcc=",".join(kwargs.get("bcc_addresses") or []) or None,
            subject=kwargs.get("subject", "Subject"),
            body_text=kwargs.get("body_html", ""),
            sent_at=timezone.now(),
            mailbox="shared@example.com",
            direction=DirectionChoice.OUTBOUND,
        )

    def _payload(self, **overrides):
        payload = {
            "subject": "Hello {{candidate_name}}",
            "body_html": "<p>Hi {{candidate_name}}</p>",
            "merge_mode": "selected_coordinator",
            "merge_coordinator_id": self.user.pk,
            "attachment_types": [],
            "request_key": "cc-bcc-key",
            "recipients": [{"candidate_id": self.candidate.pk}],
        }
        payload.update(overrides)
        return payload

    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_send_with_valid_cc_and_bcc(self, kickoff_mock):
        with self.settings(OUTLOOK_MAILBOX="shared@example.com"):
            response = self.client.post(
                "/emails/bulk-email/send/",
                self._payload(
                    cc_addresses=["Manager@Company.com", "manager@company.com"],
                    bcc_addresses=["audit@company.com"],
                    request_key="cc-bcc-send",
                ),
                format="json",
            )
        self.assertEqual(response.status_code, 201, response.data)
        batch_id = response.data["data"]["batch_id"]
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch_id, limit=10)
        self.mock_send.assert_called_once()
        _, kwargs = self.mock_send.call_args
        self.assertEqual(kwargs["cc_addresses"], ["manager@company.com"])
        self.assertEqual(kwargs["bcc_addresses"], ["audit@company.com"])
        detail = self.client.get(f"/emails/bulk-email/batches/{batch_id}/")
        self.assertEqual(detail.data["data"]["cc_addresses"], ["manager@company.com"])
        self.assertEqual(detail.data["data"]["bcc_addresses"], ["audit@company.com"])

    def test_send_rejects_invalid_cc(self):
        response = self.client.post(
            "/emails/bulk-email/send/",
            self._payload(cc_addresses=["not-an-email"], request_key="invalid-cc"),
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    @override_settings(EMAIL_MAX_CC_RECIPIENTS=1)
    def test_send_rejects_too_many_cc(self):
        response = self.client.post(
            "/emails/bulk-email/send/",
            self._payload(
                cc_addresses=["one@example.com", "two@example.com"],
                request_key="too-many-cc",
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    def test_preview_returns_cc_and_bcc(self):
        response = self.client.post(
            "/emails/bulk-email/preview/",
            {
                "candidate_id": self.candidate.pk,
                "subject": "Hello {{candidate_name}}",
                "body_html": "<p>Hi {{candidate_name}}</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
                "cc_addresses": ["Manager@Company.com"],
                "bcc_addresses": ["audit@company.com"],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        data = response.data["data"]
        self.assertEqual(data["cc_addresses"], ["manager@company.com"])
        self.assertEqual(data["bcc_addresses"], ["audit@company.com"])

    def test_config_exposes_cc_bcc_limits(self):
        with self.settings(EMAIL_MAX_CC_RECIPIENTS=15, EMAIL_MAX_BCC_RECIPIENTS=10):
            response = self.client.get("/emails/bulk-email/config/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["data"]["max_cc_recipients"], 15)
        self.assertEqual(response.data["data"]["max_bcc_recipients"], 10)

    @patch("apps.email_sync.views.bulk_email_views._kickoff_batch_processing")
    def test_email_log_stores_cc_and_bcc(self, kickoff_mock):
        with self.settings(OUTLOOK_MAILBOX="shared@example.com"):
            response = self.client.post(
                "/emails/bulk-email/send/",
                self._payload(
                    cc_addresses=["manager@company.com"],
                    bcc_addresses=["audit@company.com"],
                    request_key="email-log-cc-bcc",
                ),
                format="json",
            )
        batch_id = response.data["data"]["batch_id"]
        BulkEmailBatchProcessor(user=self.user).process(batch_id=batch_id, limit=10)
        email_log = EmailLog.objects.filter(candidate=self.candidate).order_by("-id").first()
        self.assertEqual(email_log.cc, "manager@company.com")
        self.assertEqual(email_log.bcc, "audit@company.com")
