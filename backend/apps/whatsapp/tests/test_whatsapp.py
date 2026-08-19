"""WhatsApp integration tests (require ENABLE_WHATSAPP=true)."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from apps.whatsapp.meta_helpers import (
    apply_meta_send_response,
    build_template_header_component,
    build_template_preview_content,
    mark_message_failed,
    parse_json_form_field,
    resolve_mime_type,
)
from apps.whatsapp.models import WhatsAppContact, WhatsAppConversation, WhatsAppMessage, WhatsAppTemplate
from apps.whatsapp.tasks import (
    _apply_candidate_placeholder,
    _parse_incoming_message_content,
    _replace_candidate_placeholders,
    process_incoming_message,
    process_message_status,
    process_template_status,
    process_whatsapp_webhook,
)
from apps.whatsapp.template_services import (
    build_meta_template_components,
    create_template_on_meta,
    fetch_meta_templates,
    map_meta_template_status,
    parse_meta_template_record,
    sync_meta_templates,
)

User = get_user_model()


class WhatsAppMetaHelpersTests(TestCase):
    def test_resolve_mime_type_normalizes_text_html(self):
        self.assertEqual(resolve_mime_type("file.html", "text/html"), "text/plain")

    def test_build_template_header_component_document(self):
        component = build_template_header_component("media123", "document", "offer.pdf")
        self.assertEqual(component["parameters"][0]["document"]["filename"], "offer.pdf")

    def test_build_template_preview_content_with_template(self):
        WhatsAppTemplate.objects.create(
            name="hello",
            category="MARKETING",
            language="en",
            body="Hello {{1}}",
        )
        content = build_template_preview_content(
            "hello",
            "en",
            [{"type": "body", "parameters": [{"type": "text", "text": "World"}]}],
        )
        self.assertIn("Hello World", content)

    def test_parse_json_form_field(self):
        self.assertEqual(parse_json_form_field('["a"]', []), ["a"])
        self.assertEqual(parse_json_form_field("not-json", []), [])

    def test_apply_meta_send_response_success(self):
        contact = WhatsAppContact.objects.create(phone_number="919999999999", name="Test")
        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id="msg-1",
            direction="outbound",
            message_type="text",
            status="processing",
        )
        response = MagicMock(status_code=200)
        with patch("apps.whatsapp.meta_helpers.broadcast_message_status") as broadcast:
            apply_meta_send_response(msg, response, {"messages": [{"id": "wamid-123"}]})
        msg.refresh_from_db()
        self.assertEqual(msg.status, "sent")
        self.assertEqual(msg.message_id, "wamid-123")
        broadcast.assert_called_once()

    def test_mark_message_failed(self):
        contact = WhatsAppContact.objects.create(phone_number="919999999998", name="Fail")
        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id="msg-2",
            direction="outbound",
            message_type="text",
            status="processing",
        )
        mark_message_failed(msg, "boom")
        msg.refresh_from_db()
        self.assertEqual(msg.status, "failed")
        self.assertEqual(msg.error_reason, "boom")


class WhatsAppTemplateServicesTests(TestCase):
    def test_map_meta_template_status(self):
        self.assertEqual(map_meta_template_status("APPROVED"), "Approved")
        self.assertEqual(map_meta_template_status("UNKNOWN"), "Pending Approval")

    def test_parse_meta_template_record(self):
        parsed = parse_meta_template_record(
            {
                "components": [
                    {"type": "HEADER", "format": "TEXT", "text": "Hi"},
                    {"type": "BODY", "text": "Body"},
                    {"type": "FOOTER", "text": "Footer"},
                    {
                        "type": "BUTTONS",
                        "buttons": [{"type": "QUICK_REPLY", "text": "Yes"}],
                    },
                ]
            }
        )
        self.assertEqual(parsed["header_content"], "Hi")
        self.assertEqual(parsed["body_text"], "Body")
        self.assertEqual(parsed["footer_text"], "Footer")
        self.assertEqual(len(parsed["buttons"]), 1)

    def test_sync_meta_templates_creates_and_prunes(self):
        synced, deleted = sync_meta_templates(
            [
                {
                    "id": "tpl-1",
                    "name": "welcome",
                    "category": "MARKETING",
                    "language": "en",
                    "status": "APPROVED",
                    "components": [{"type": "BODY", "text": "Welcome"}],
                }
            ]
        )
        self.assertEqual(synced, 1)
        self.assertEqual(deleted, 0)
        self.assertTrue(WhatsAppTemplate.objects.filter(name="welcome").exists())

        stale = WhatsAppTemplate.objects.create(
            name="old-template",
            category="MARKETING",
            language="en",
            body="old",
            status="Approved",
        )
        _, deleted = sync_meta_templates(
            [
                {
                    "id": "tpl-1",
                    "name": "welcome",
                    "category": "MARKETING",
                    "language": "en",
                    "status": "APPROVED",
                    "components": [{"type": "BODY", "text": "Welcome"}],
                }
            ]
        )
        stale.refresh_from_db()
        self.assertTrue(stale.is_deleted)
        self.assertEqual(deleted, 1)

    def test_build_meta_template_components_body_footer(self):
        request = MagicMock(FILES={})
        components = build_meta_template_components(
            {"body": "Hello", "footer": "Bye", "buttons": [{"type": "QUICK_REPLY", "text": "OK"}]},
            request,
        )
        types = [component["type"] for component in components]
        self.assertEqual(types, ["BODY", "FOOTER", "BUTTONS"])

    @override_settings(WHATSAPP_WABA_ID="", WHATSAPP_ACCESS_TOKEN="")
    def test_fetch_meta_templates_returns_mocks_without_credentials(self):
        templates, error = fetch_meta_templates()
        self.assertIsNone(error)
        self.assertEqual(len(templates), 2)

    @override_settings(WHATSAPP_WABA_ID="", WHATSAPP_ACCESS_TOKEN="")
    def test_create_template_on_meta_without_credentials(self):
        request = MagicMock(FILES={})
        meta_id, template_status = create_template_on_meta(
            {"name": "x", "language": "en", "category": "MARKETING", "body": "Body"},
            request,
        )
        self.assertIsNone(meta_id)
        self.assertEqual(template_status, "DRAFT")

    @override_settings(WHATSAPP_WABA_ID="waba123", WHATSAPP_ACCESS_TOKEN="token123")
    def test_create_template_on_meta_success(self):
        request = MagicMock(FILES={})
        mock_response = MagicMock(ok=True)
        mock_response.json.return_value = {"id": "meta-tpl-1", "status": "PENDING"}
        with patch("apps.whatsapp.template_services.requests.post", return_value=mock_response):
            meta_id, template_status = create_template_on_meta(
                {
                    "name": "remote_tpl",
                    "language": "en",
                    "category": "MARKETING",
                    "body": "Hello",
                    "header_type": "TEXT",
                    "header_content": "Header",
                },
                request,
            )
        self.assertEqual(meta_id, "meta-tpl-1")
        self.assertEqual(template_status, "Pending Approval")

    def test_process_incoming_image_triggers_download(self):
        with patch("apps.whatsapp.tasks.download_whatsapp_media.delay") as delay:
            process_incoming_message(
                {"contacts": [{"profile": {"name": "Img"}}]},
                {
                    "from": "+919888800001",
                    "id": "img-1",
                    "type": "image",
                    "image": {"id": "media-99", "mime_type": "image/jpeg", "caption": "pic"},
                },
            )
        delay.assert_called_once()

    def test_process_message_status_failed_sets_error(self):
        contact = WhatsAppContact.objects.create(phone_number="919888800002", name="Fail Status")
        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id="fail-1",
            direction="outbound",
            message_type="text",
            status="sent",
        )
        process_message_status(
            {
                "id": "fail-1",
                "status": "failed",
                "errors": [{"message": "Number invalid"}],
            }
        )
        msg.refresh_from_db()
        self.assertEqual(msg.status, "failed")
        self.assertEqual(msg.error_reason, "Number invalid")


class WhatsAppTaskTests(TestCase):
    def test_parse_incoming_message_content_variants(self):
        text = _parse_incoming_message_content({"type": "text", "text": {"body": "Hi"}})
        self.assertEqual(text[0], "Hi")

        button = _parse_incoming_message_content({"type": "button", "button": {"text": "OK"}})
        self.assertEqual(button[0], "OK")

        interactive = _parse_incoming_message_content(
            {
                "type": "interactive",
                "interactive": {"type": "button_reply", "button_reply": {"title": "Yes"}},
            }
        )
        self.assertEqual(interactive[0], "Yes")

    def test_process_incoming_message_creates_contact_and_conversation(self):
        with patch("apps.whatsapp.tasks.download_whatsapp_media.delay"):
            process_incoming_message(
                {"contacts": [{"profile": {"name": "Alice"}}]},
                {"from": "+919888877777", "id": "in-1", "type": "text", "text": {"body": "Hello"}},
            )
        contact = WhatsAppContact.objects.get(phone_number="919888877777")
        self.assertEqual(contact.name, "Alice")
        self.assertEqual(contact.unread, 1)
        self.assertTrue(WhatsAppMessage.objects.filter(message_id="in-1").exists())
        self.assertTrue(WhatsAppConversation.objects.filter(contact=contact).exists())

    def test_process_message_status_updates_message(self):
        contact = WhatsAppContact.objects.create(phone_number="919777766666", name="Bob")
        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id="out-1",
            direction="outbound",
            message_type="text",
            status="sent",
        )
        with patch("apps.whatsapp.tasks.broadcast_message_status") as broadcast:
            process_message_status({"id": "out-1", "status": "delivered"})
        msg.refresh_from_db()
        self.assertEqual(msg.status, "delivered")
        broadcast.assert_called_once()

    def test_process_template_status_updates_templates(self):
        WhatsAppTemplate.objects.create(
            name="promo",
            category="MARKETING",
            language="en",
            body="Promo",
            status="Pending Approval",
        )
        process_template_status(
            {"message_template_name": "promo", "event": "APPROVED", "message_template_language": "en"}
        )
        self.assertEqual(WhatsAppTemplate.objects.get(name="promo").status, "APPROVED")

    def test_process_whatsapp_webhook_dispatches(self):
        payload = {
            "entry": [
                {
                    "changes": [
                        {
                            "value": {
                                "messages": [
                                    {
                                        "from": "919666655555",
                                        "id": "in-2",
                                        "type": "text",
                                        "text": {"body": "Ping"},
                                    }
                                ]
                            }
                        }
                    ]
                }
            ]
        }
        with patch("apps.whatsapp.tasks.process_incoming_message") as incoming:
            process_whatsapp_webhook(payload)
        incoming.assert_called_once()

    def test_replace_candidate_placeholders(self):
        candidate = MagicMock(full_name="Jane Doe", email="jane@example.com", company=None)
        components = [{"type": "body", "parameters": [{"type": "text", "text": "Hi {first_name} {email}"}]}]
        updated = _replace_candidate_placeholders(components, candidate)
        self.assertIn("Jane", updated[0]["parameters"][0]["text"])
        self.assertIn("jane@example.com", updated[0]["parameters"][0]["text"])

    def test_apply_candidate_placeholder(self):
        candidate = MagicMock(full_name="John Smith", email="j@x.com", company=None)
        self.assertIn("John", _apply_candidate_placeholder("Hello {first_name}", candidate))


@override_settings(
    ENABLE_WHATSAPP=True,
    WHATSAPP_VERIFY_TOKEN="test-verify-token",
    WHATSAPP_APP_SECRET="",
    CELERY_TASK_ALWAYS_EAGER=True,
)
class WhatsAppViewTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="wa-user@example.com", password="testpass123")
        self.client.force_authenticate(user=self.user)

    def test_webhook_verification_challenge(self):
        response = self.client.get(
            "/whatsapp/webhook/",
            {"hub.mode": "subscribe", "hub.verify_token": "test-verify-token", "hub.challenge": "12345"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content.decode(), "12345")

    def test_webhook_post_queues_payload(self):
        with patch("apps.whatsapp.views.process_whatsapp_webhook.delay") as delay:
            response = self.client.post("/whatsapp/webhook/", {"entry": []}, format="json")
        self.assertEqual(response.status_code, 200)
        delay.assert_called_once()

    def test_contacts_unread_count(self):
        WhatsAppContact.objects.create(phone_number="919111122222", name="A", unread=2)
        WhatsAppContact.objects.create(phone_number="919111133333", name="B", unread=3)
        response = self.client.get("/whatsapp/contacts/unread_count/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["unread_count"], 5)

    def test_get_or_create_by_phone(self):
        response = self.client.post(
            "/whatsapp/contacts/get_or_create_by_phone/",
            {"phone_number": "+919555566666", "name": "Candidate"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["phone_number"], "919555566666")

    def test_mark_read_clears_unread(self):
        contact = WhatsAppContact.objects.create(phone_number="919444433333", name="Unread", unread=4)
        response = self.client.post(f"/whatsapp/contacts/{contact.id}/mark_read/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        contact.refresh_from_db()
        self.assertEqual(contact.unread, 0)

    @override_settings(WHATSAPP_WABA_ID="", WHATSAPP_ACCESS_TOKEN="")
    def test_sync_meta_mock_templates(self):
        response = self.client.post("/whatsapp/templates/sync_meta/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = response.json()
        self.assertTrue(payload["success"])
        self.assertGreaterEqual(payload["syncedCount"], 1)
        self.assertTrue(WhatsAppTemplate.objects.filter(name="hello_world").exists())

    def test_public_config_reports_whatsapp_enabled(self):
        response = self.client.get("/config/public/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = response.json()
        data = body.get("data", body)
        self.assertTrue(data.get("enable_whatsapp"))

    def test_list_contacts_and_messages(self):
        contact = WhatsAppContact.objects.create(phone_number="919333322222", name="List Me")
        WhatsAppMessage.objects.create(
            contact=contact,
            message_id="list-msg-1",
            direction="inbound",
            message_type="text",
            content="Hi",
            status="received",
        )
        contacts = self.client.get("/whatsapp/contacts/")
        self.assertEqual(contacts.status_code, status.HTTP_200_OK)
        messages = self.client.get(f"/whatsapp/messages/?contact={contact.id}")
        self.assertEqual(messages.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(len(messages.json()), 1)

    def test_send_template_queues_message(self):
        contact = WhatsAppContact.objects.create(phone_number="919222211111", name="Template Target")
        WhatsAppTemplate.objects.create(
            name="hello",
            category="MARKETING",
            language="en",
            body="Hello {{1}}",
            status="Approved",
        )
        with patch("django.db.transaction.on_commit", side_effect=lambda func: func()):
            with patch("apps.whatsapp.views.send_whatsapp_template.delay") as delay:
                response = self.client.post(
                    f"/whatsapp/contacts/{contact.id}/send_template/",
                    {"templateName": "hello", "languageCode": "en", "components": []},
                    format="json",
                )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        delay.assert_called_once()
        self.assertTrue(WhatsAppMessage.objects.filter(contact=contact, message_type="template").exists())

    def test_send_message_requires_active_window(self):
        contact = WhatsAppContact.objects.create(phone_number="919111100000", name="Expired")
        WhatsAppConversation.objects.create(contact=contact)
        response = self.client.post(
            f"/whatsapp/contacts/{contact.id}/send_message/",
            {"message": "Hello"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    @override_settings(WHATSAPP_WABA_ID="", WHATSAPP_ACCESS_TOKEN="")
    def test_create_template_saves_draft_without_meta(self):
        response = self.client.post(
            "/whatsapp/templates/",
            {
                "name": "local_only",
                "category": "MARKETING",
                "language": "en",
                "body": "Draft body",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(WhatsAppTemplate.objects.get(name="local_only").status, "DRAFT")

