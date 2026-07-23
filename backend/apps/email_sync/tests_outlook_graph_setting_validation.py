"""
Tests for Outlook Graph setting placeholder validation.
"""

from __future__ import annotations

from django.test import SimpleTestCase, override_settings

from apps.email_sync.config.outlook_graph_setting_validation import (
    is_azure_client_secret_id_not_value,
    is_outlook_graph_placeholder_value,
)
from apps.email_sync.config import EmailProviderFactory, OutlookGraphEmailConfig
from apps.email_sync.config.constants import OUTLOOK_GRAPH_REQUIRED_SETTINGS


class OutlookGraphPlaceholderValidationTests(SimpleTestCase):
    def test_empty_and_whitespace_are_placeholders(self):
        self.assertTrue(is_outlook_graph_placeholder_value(""))
        self.assertTrue(is_outlook_graph_placeholder_value("   "))
        self.assertTrue(is_outlook_graph_placeholder_value(None))

    def test_change_me_literals_are_placeholders(self):
        for value in (
            "CHANGE-ME",
            "change-me",
            "CHANGE_ME",
            "CHANGE-ME@yourcompany.com",
            "CHANGE_ME@yourcompany.com",
            "CHANGE-ME@gmail.com",
            "CHANGE-ME-tenant",
        ):
            self.assertTrue(is_outlook_graph_placeholder_value(value), value)

    def test_realistic_values_are_not_placeholders(self):
        for value in (
            "11111111-2222-3333-4444-555555555555",
            "app-client-id-guid",
            "super-secret-value",
            "recruiting@tech-beam.com",
            "mailbox@example.com",
        ):
            self.assertFalse(is_outlook_graph_placeholder_value(value), value)

    def test_azure_client_secret_uuid_is_secret_id_not_value(self):
        self.assertTrue(
            is_azure_client_secret_id_not_value("cb3a2d3f-9184-4170-8d99-9b11b781c5db")
        )
        self.assertFalse(is_azure_client_secret_id_not_value("ias8Q~exampleSecretValue"))
        self.assertFalse(is_azure_client_secret_id_not_value(""))


@override_settings(
    AZURE_TENANT_ID="CHANGE-ME",
    AZURE_CLIENT_ID="CHANGE-ME",
    AZURE_CLIENT_SECRET="CHANGE-ME",
    OUTLOOK_MAILBOX="CHANGE-ME@yourcompany.com",
)
class OutlookGraphEmailConfigPlaceholderTests(SimpleTestCase):
    def test_is_configured_false_for_placeholder_values(self):
        self.assertFalse(OutlookGraphEmailConfig.is_configured())

    def test_missing_settings_lists_all_required_keys_for_placeholders(self):
        missing = OutlookGraphEmailConfig.missing_settings()
        self.assertEqual(set(missing), set(OUTLOOK_GRAPH_REQUIRED_SETTINGS))

    def test_factory_is_available_false_for_placeholders(self):
        self.assertFalse(EmailProviderFactory.is_available())


@override_settings(
    AZURE_TENANT_ID="2760ac4a-d040-4cfd-88c2-99bb7f87d689",
    AZURE_CLIENT_ID="81ab57ec-2fdd-49a1-99cf-eac5d274fb20",
    AZURE_CLIENT_SECRET="cb3a2d3f-9184-4170-8d99-9b11b781c5db",
    OUTLOOK_MAILBOX="info@tech-beam.com",
)
class OutlookGraphSecretIdMisconfigurationTests(SimpleTestCase):
    def test_uuid_client_secret_treated_as_not_configured(self):
        self.assertFalse(OutlookGraphEmailConfig.is_configured())
        self.assertIn("AZURE_CLIENT_SECRET", OutlookGraphEmailConfig.missing_settings())
        self.assertFalse(EmailProviderFactory.is_available())
