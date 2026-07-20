"""
Tests for email provider configuration and factory.
"""

from __future__ import annotations

import inspect

from django.test import SimpleTestCase, TestCase, override_settings

from apps.email_sync.config import (
    EmailConfigurationError,
    EmailProviderFactory,
    OutlookGraphEmailConfig,
    email_not_configured_response,
)
from apps.email_sync.config.constants import (
    EMAIL_ERROR_CODE_NOT_CONFIGURED,
    EMAIL_NOT_CONFIGURED_MESSAGE,
    OUTLOOK_GRAPH_REQUIRED_SETTINGS,
)
from apps.email_sync.providers.outlook_auth import OutlookClientCredentialsAuth


@override_settings(
    AZURE_TENANT_ID="",
    AZURE_CLIENT_ID="",
    AZURE_CLIENT_SECRET="",
    OUTLOOK_MAILBOX="",
)
class OutlookGraphEmailConfigTests(SimpleTestCase):
    def test_is_configured_false_when_any_required_setting_missing(self):
        self.assertFalse(OutlookGraphEmailConfig.is_configured())

    def test_missing_settings_lists_all_required_keys(self):
        missing = OutlookGraphEmailConfig.missing_settings()
        self.assertEqual(set(missing), set(OUTLOOK_GRAPH_REQUIRED_SETTINGS))

    @override_settings(
        AZURE_TENANT_ID="tenant",
        AZURE_CLIENT_ID="client",
        AZURE_CLIENT_SECRET="secret",
        OUTLOOK_MAILBOX="mailbox@example.com",
    )
    def test_is_configured_true_when_all_settings_present(self):
        self.assertTrue(OutlookGraphEmailConfig.is_configured())
        self.assertEqual(OutlookGraphEmailConfig.missing_settings(), [])


@override_settings(
    AZURE_TENANT_ID="",
    AZURE_CLIENT_ID="",
    AZURE_CLIENT_SECRET="",
    OUTLOOK_MAILBOX="",
)
class EmailProviderFactoryTests(SimpleTestCase):
    def test_is_available_false_when_unconfigured(self):
        self.assertFalse(EmailProviderFactory.is_available())

    def test_get_sender_raises_with_constant_code_and_message(self):
        with self.assertRaises(EmailConfigurationError) as ctx:
            EmailProviderFactory.get_sender()
        exc = ctx.exception
        self.assertEqual(exc.code, EMAIL_ERROR_CODE_NOT_CONFIGURED)
        self.assertEqual(exc.message, EMAIL_NOT_CONFIGURED_MESSAGE)
        self.assertEqual(set(exc.missing_settings), set(OUTLOOK_GRAPH_REQUIRED_SETTINGS))

    @override_settings(
        AZURE_TENANT_ID="tenant",
        AZURE_CLIENT_ID="client",
        AZURE_CLIENT_SECRET="secret",
        OUTLOOK_MAILBOX="mailbox@example.com",
    )
    def test_get_sender_returns_shared_mailbox_sender_when_configured(self):
        from apps.email_sync.services.shared_mailbox_sender import SharedMailboxSender

        sender = EmailProviderFactory.get_sender()
        self.assertIsInstance(sender, SharedMailboxSender)

    def test_email_not_configured_response_shape(self):
        response = email_not_configured_response(missing_settings=["AZURE_CLIENT_ID"])
        self.assertEqual(response.status_code, 503)
        self.assertFalse(response.data["success"])
        self.assertEqual(
            response.data["error"]["code"],
            EMAIL_ERROR_CODE_NOT_CONFIGURED,
        )
        self.assertEqual(
            response.data["error"]["message"],
            EMAIL_NOT_CONFIGURED_MESSAGE,
        )


class OutlookAuthConfigDelegationTests(SimpleTestCase):
    def test_validate_config_delegates_to_outlook_graph_config(self):
        source = inspect.getsource(OutlookClientCredentialsAuth._validate_config)
        self.assertIn("OutlookGraphEmailConfig.ensure_configured", source)
        self.assertNotIn('missing.append("AZURE_CLIENT_ID")', source)


@override_settings(
    AZURE_TENANT_ID="",
    AZURE_CLIENT_ID="",
    AZURE_CLIENT_SECRET="",
    OUTLOOK_MAILBOX="",
)
class EmailUnconfiguredApiTests(TestCase):
    def setUp(self):
        from django.contrib.auth import get_user_model

        from apps.candidates.models import Candidate

        self.User = get_user_model()
        self.user = self.User.objects.create_user(email="unconfigured-bulk@example.com", password="x")
        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Candidate",
            primary_email="candidate@example.com",
        )

    def test_bulk_send_returns_503_when_email_not_configured(self):
        from rest_framework.test import APIClient

        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.post(
            "/emails/bulk-email/send/",
            {
                "subject": "Hello",
                "body_html": "<p>Hi</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
                "attachment_types": [],
                "request_key": "unconfigured-req",
                "recipients": [{"candidate_id": self.candidate.pk}],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.data["error"]["code"], EMAIL_ERROR_CODE_NOT_CONFIGURED)

    def test_bulk_config_still_200_with_email_configured_false(self):
        from rest_framework.test import APIClient

        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.get("/emails/bulk-email/config/")
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.data["data"]["email_configured"])

    @override_settings(
        AZURE_TENANT_ID="CHANGE-ME",
        AZURE_CLIENT_ID="CHANGE-ME",
        AZURE_CLIENT_SECRET="CHANGE-ME",
        OUTLOOK_MAILBOX="CHANGE-ME@yourcompany.com",
    )
    def test_bulk_send_returns_503_for_placeholder_settings(self):
        from rest_framework.test import APIClient

        from apps.email_sync.models import BulkEmailBatch

        before = BulkEmailBatch.objects.count()
        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.post(
            "/emails/bulk-email/send/",
            {
                "subject": "Hello",
                "body_html": "<p>Hi</p>",
                "merge_mode": "selected_coordinator",
                "merge_coordinator_id": self.user.pk,
                "attachment_types": [],
                "request_key": "placeholder-req",
                "recipients": [{"candidate_id": self.candidate.pk}],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.data["error"]["code"], EMAIL_ERROR_CODE_NOT_CONFIGURED)
        self.assertEqual(BulkEmailBatch.objects.count(), before)

    def test_candidate_send_returns_503_when_email_not_configured(self):
        from rest_framework.test import APIClient

        client = APIClient()
        client.force_authenticate(user=self.user)
        response = client.post(
            f"/candidates/candidates/{self.candidate.pk}/send-email/",
            {
                "subject": "Hello",
                "body_html": "<p>Hi</p>",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.data["error"]["code"], EMAIL_ERROR_CODE_NOT_CONFIGURED)
