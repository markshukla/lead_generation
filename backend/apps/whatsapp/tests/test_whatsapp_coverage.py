"""Targeted coverage tests for remaining WhatsApp Sonar gaps."""

from __future__ import annotations

import json
import os
import tempfile
from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.test import APITestCase

from apps.candidates.models import Candidate
from apps.whatsapp.meta_helpers import (
    apply_meta_send_response,
    begin_outbound_message,
    broadcast_chat_message,
    build_template_preview_content,
    chat_message_payload,
    handle_send_max_retries,
    media_component_type_for_mime,
    resolve_mime_type,
    safe_group_send,
    upload_bytes_to_meta,
)
from apps.whatsapp.models import WhatsAppContact, WhatsAppConversation, WhatsAppMessage, WhatsAppTemplate
from apps.whatsapp.serializers import (
    WhatsAppContactSerializer,
    WhatsAppMessageSerializer,
    WhatsAppTemplateSerializer,
)
from apps.whatsapp.tasks import (
    _dispatch_webhook_change,
    _parse_incoming_message_content,
    download_whatsapp_media,
    process_bulk_whatsapp_messages,
    process_message_status,
    process_whatsapp_webhook,
    send_whatsapp_text,
    upload_media_to_meta_resumable,
)
from apps.whatsapp.template_services import (
    _map_template_button,
    _update_template_from_meta,
    build_meta_template_components,
    create_template_on_meta,
    fetch_meta_templates,
    sync_meta_templates,
)

User = get_user_model()
TEST_MEDIA_ROOT = tempfile.mkdtemp(prefix="whatsapp_cov_media_")


class WhatsAppMetaHelperCoverageTests(TestCase):
    def test_resolve_mime_type_fallback_and_media_types(self):
        self.assertEqual(resolve_mime_type("unknown.bin"), "application/octet-stream")
        self.assertEqual(media_component_type_for_mime("image/png"), "image")
        self.assertEqual(media_component_type_for_mime("video/mp4"), "video")
        self.assertEqual(media_component_type_for_mime("application/pdf"), "document")

    def test_apply_meta_send_response_failure(self):
        contact = WhatsAppContact.objects.create(phone_number="919111111111", name="Fail")
        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id="fail-meta",
            direction="outbound",
            message_type="text",
            status="processing",
        )
        response = MagicMock(status_code=400)
        with patch("apps.whatsapp.meta_helpers.broadcast_message_status") as broadcast:
            apply_meta_send_response(msg, response, {"error": {"message": "Bad request"}})
        msg.refresh_from_db()
        self.assertEqual(msg.status, "failed")
        broadcast.assert_called_once()

    def test_begin_outbound_message_missing(self):
        self.assertIsNone(begin_outbound_message(999999))

    def test_handle_send_max_retries_marks_failed(self):
        contact = WhatsAppContact.objects.create(phone_number="919222222222", name="Retry")
        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id="retry-1",
            direction="outbound",
            message_type="text",
            status="processing",
        )
        task = MagicMock(request=MagicMock(retries=3), max_retries=3)
        with patch("apps.whatsapp.meta_helpers.broadcast_message_status") as broadcast:
            handle_send_max_retries(task, msg.id, RuntimeError("boom"), "send_whatsapp_text")
        msg.refresh_from_db()
        self.assertEqual(msg.status, "failed")
        broadcast.assert_called_once()

    def test_build_template_preview_with_header_footer_buttons(self):
        WhatsAppTemplate.objects.create(
            name="rich_tpl",
            category="MARKETING",
            language="en",
            header_type="TEXT",
            header_content="Welcome",
            body="Hello {{1}}",
            footer="Thanks",
            buttons=[
                {"type": "URL", "text": "Site", "urlValue": "https://example.com"},
                {"type": "PHONE", "text": "Call", "phoneNumber": "+919999999999"},
            ],
        )
        preview = build_template_preview_content(
            "rich_tpl",
            "en",
            [{"type": "body", "parameters": [{"type": "text", "text": "World"}]}],
        )
        self.assertIn("Welcome", preview)
        self.assertIn("Thanks", preview)
        self.assertIn("Site", preview)

    def test_safe_group_send_no_channel_layer(self):
        with patch("apps.whatsapp.meta_helpers.get_channel_layer", return_value=None):
            safe_group_send("whatsapp_1", {"type": "noop"})

    def test_upload_bytes_to_meta_failure(self):
        response = MagicMock(status_code=400)
        response.json.return_value = {"error": {"message": "upload denied"}}
        with patch("apps.whatsapp.meta_helpers.requests.post", return_value=response):
            result, error = upload_bytes_to_meta("phone", "token", b"x", "file.bin")
        self.assertIsNone(result)
        self.assertIn("upload denied", error)

    def test_chat_message_payload_and_broadcast(self):
        contact = WhatsAppContact.objects.create(phone_number="919333333333", name="Chat")
        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id="chat-1",
            direction="inbound",
            message_type="text",
            content="Hi",
            status="received",
        )
        payload = chat_message_payload(msg, extra="value")
        self.assertEqual(payload["extra"], "value")
        with patch("apps.whatsapp.meta_helpers.safe_group_send") as send:
            broadcast_chat_message(contact.id, msg)
        send.assert_called_once()


class WhatsAppSerializerCoverageTests(TestCase):
    def test_contact_serializer_last_message_fields(self):
        contact = WhatsAppContact.objects.create(phone_number="919444444444", name="Serial")
        WhatsAppMessage.objects.create(
            contact=contact,
            message_id="ser-1",
            direction="inbound",
            message_type="text",
            content="Last msg",
            status="received",
        )
        data = WhatsAppContactSerializer(contact).data
        self.assertEqual(data["last_message"], "Last msg")
        self.assertEqual(data["last_message_direction"], "inbound")
        self.assertEqual(data["last_message_status"], "received")

    def test_contact_serializer_strips_phone(self):
        serializer = WhatsAppContactSerializer(data={"phone_number": "+91-98765-43210", "name": "X"})
        self.assertTrue(serializer.is_valid())
        self.assertEqual(serializer.validated_data["phone_number"], "919876543210")

    def test_message_serializer_attachment_url(self):
        contact = WhatsAppContact.objects.create(phone_number="919555555555", name="Attach")
        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id="att-ser",
            direction="outbound",
            message_type="document",
            status="sent",
        )
        self.assertIsNone(WhatsAppMessageSerializer(msg).data["attachment_url"])

    @override_settings(USE_S3=False, USE_LOCAL_MEDIA=False)
    def test_message_serializer_attachment_url_uses_private_storage_url(self):
        from unittest.mock import patch

        contact = WhatsAppContact.objects.create(phone_number="919555555556", name="Attach Signed")
        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id="att-signed",
            direction="outbound",
            message_type="document",
            status="sent",
            attachment_name="report.docx",
        )
        msg.attachment.name = "whatsapp_media/2026/08/19/517d1354_report.docx"
        msg.save(update_fields=["attachment"])

        with patch(
            "core.s3_helper.build_private_file_url",
            return_value="https://example.supabase.co/storage/v1/object/sign/lead-gen/whatsapp_media/report.docx?token=abc",
        ) as mock_build_url:
            url = WhatsAppMessageSerializer(msg).data["attachment_url"]

        self.assertEqual(
            url,
            "https://example.supabase.co/storage/v1/object/sign/lead-gen/whatsapp_media/report.docx?token=abc",
        )
        mock_build_url.assert_called_once()

    def test_build_attachment_preview_url_delegates_to_storage_helper(self):
        from unittest.mock import MagicMock, patch

        from apps.whatsapp.meta_helpers import build_attachment_preview_url

        attachment = MagicMock()
        with patch(
            "core.s3_helper.build_private_file_url",
            return_value="https://signed.example/file.pdf",
        ) as mock_build_url:
            url = build_attachment_preview_url(attachment, request=None)

        self.assertEqual(url, "https://signed.example/file.pdf")
        mock_build_url.assert_called_once_with(attachment, request=None)

    def test_template_serializer_invalid_button_phone(self):
        serializer = WhatsAppTemplateSerializer(
            data={
                "name": "btn_tpl",
                "category": "MARKETING",
                "language": "en",
                "body": "Body",
                "buttons": [{"type": "PHONE_NUMBER", "text": "Call", "phoneNumber": "invalid"}],
            }
        )
        self.assertFalse(serializer.is_valid())
        self.assertIn("buttons", serializer.errors)

    def test_template_serializer_update_pops_body_variables(self):
        template = WhatsAppTemplate.objects.create(
            name="upd_tpl",
            category="MARKETING",
            language="en",
            body="Old",
        )
        serializer = WhatsAppTemplateSerializer(
            template,
            data={"body": "New", "body_variables": ["x"]},
            partial=True,
        )
        self.assertTrue(serializer.is_valid())
        updated = serializer.save()
        self.assertEqual(updated.body, "New")


@override_settings(
    ENABLE_WHATSAPP=True,
    WHATSAPP_PHONE_NUMBER_ID="phone123",
    WHATSAPP_ACCESS_TOKEN="token123",
    FACEBOOK_APP_ID="app123",
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=TEST_MEDIA_ROOT,
    CELERY_TASK_ALWAYS_EAGER=True,
)
class WhatsAppTaskCoverageTests(TestCase):
    def test_upload_media_to_meta_resumable_success(self):
        with tempfile.NamedTemporaryFile(delete=False, suffix=".txt") as tmp:
            tmp.write(b"sample")
            tmp_path = tmp.name
        try:
            session_response = MagicMock(ok=True)
            session_response.json.return_value = {"id": "session-1"}
            upload_response = MagicMock(ok=True)
            upload_response.json.return_value = {"h": "handle-abc"}
            with patch("apps.whatsapp.tasks.requests.post", side_effect=[session_response, upload_response]):
                handle = upload_media_to_meta_resumable(tmp_path, "text/plain")
            self.assertEqual(handle, "handle-abc")
        finally:
            os.unlink(tmp_path)

    def test_upload_media_to_meta_resumable_missing_credentials(self):
        with override_settings(FACEBOOK_APP_ID="", WHATSAPP_ACCESS_TOKEN=""):
            self.assertIsNone(upload_media_to_meta_resumable("/tmp/x", "text/plain"))

    def test_process_bulk_with_temp_file(self):
        user = User.objects.create_user(email="bulk-temp@example.com", password="pass12345")
        candidate = Candidate.objects.create(
            user=user,
            full_name="Temp Bulk",
            primary_email="bulk-temp@example.com",
            phone="919800800800",
        )
        temp_path = default_storage.save("whatsapp_media_temp/header.pdf", ContentFile(b"%PDF"))
        with patch.object(default_storage, "delete") as delete_storage:
            with patch("apps.whatsapp.tasks.send_whatsapp_template.delay") as delay:
                process_bulk_whatsapp_messages(
                    [candidate.id],
                    "hello",
                    "en",
                    [],
                    temp_path,
                    "header.pdf",
                )
        delay.assert_called_once()
        self.assertTrue(default_storage.exists(temp_path))
        delete_storage.assert_not_called()

    def test_send_whatsapp_text_max_retries(self):
        contact = WhatsAppContact.objects.create(phone_number="919666666666", name="TextRetry")
        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id="text-retry",
            direction="outbound",
            message_type="text",
            status="queued",
        )
        with patch("apps.whatsapp.tasks.begin_outbound_message", side_effect=RuntimeError("network")):
            with patch("apps.whatsapp.tasks.handle_send_max_retries") as handle_retry:
                with self.assertRaises(RuntimeError):
                    send_whatsapp_text.run(msg.id, "Hello")
                handle_retry.assert_called_once()

    def test_download_whatsapp_media_failures(self):
        contact = WhatsAppContact.objects.create(phone_number="919777777777", name="DL")
        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id="dl-fail",
            direction="inbound",
            message_type="image",
            status="received",
        )
        with override_settings(WHATSAPP_ACCESS_TOKEN=""):
            download_whatsapp_media.run(msg.id, "media-x", "image/jpeg")

        bad_url = MagicMock(ok=False)
        with patch("apps.whatsapp.tasks.requests.get", return_value=bad_url):
            download_whatsapp_media.run(msg.id, "media-y", "image/jpeg")

    def test_process_message_status_duplicate_and_conversation_fields(self):
        contact = WhatsAppContact.objects.create(phone_number="919888888888", name="Status")
        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id="status-dup",
            direction="outbound",
            message_type="text",
            status="delivered",
        )
        process_message_status({"id": "status-dup", "status": "delivered"})
        process_message_status(
            {
                "id": "status-dup",
                "status": "read",
                "conversation": {"id": "conv-1"},
                "pricing": {"category": "marketing"},
            }
        )
        msg.refresh_from_db()
        self.assertEqual(msg.status, "read")
        self.assertEqual(msg.conversation_id, "conv-1")

    def test_webhook_dispatch_template_status_and_empty_entry(self):
        process_whatsapp_webhook({})
        with patch("apps.whatsapp.tasks.process_template_status") as template_status:
            _dispatch_webhook_change(
                {
                    "field": "message_template_status_update",
                    "value": {"message_template_name": "promo", "event": "APPROVED"},
                }
            )
        template_status.assert_called_once()

    def test_parse_incoming_list_reply_and_media_caption(self):
        list_reply = _parse_incoming_message_content(
            {
                "type": "interactive",
                "interactive": {"type": "list_reply", "list_reply": {"title": "Option A"}},
            }
        )
        self.assertEqual(list_reply[0], "Option A")
        media = _parse_incoming_message_content(
            {"type": "image", "image": {"id": "m1", "mime_type": "image/png", "caption": "pic"}}
        )
        self.assertEqual(media[0], "pic")


class WhatsAppTemplateServiceCoverageTests(TestCase):
    def test_map_template_button_variants(self):
        self.assertEqual(_map_template_button({"type": "QUICK_REPLY", "text": "Yes"})["type"], "QUICK_REPLY")
        self.assertEqual(
            _map_template_button({"type": "PHONE_NUMBER", "text": "Call", "phoneNumber": "+911"})["type"],
            "PHONE_NUMBER",
        )
        self.assertEqual(
            _map_template_button({"type": "URL", "text": "Go", "urlValue": "https://x.com"})["type"],
            "URL",
        )
        self.assertEqual(_map_template_button({"type": "COPY_CODE", "offerCode": "SAVE10"})["type"], "COPY_CODE")
        self.assertEqual(_map_template_button({"type": "FLOW", "text": "Flow"})["type"], "FLOW")
        self.assertIsNone(_map_template_button({"type": "UNKNOWN"}))

    @override_settings(WHATSAPP_WABA_ID="waba123", WHATSAPP_ACCESS_TOKEN="token123")
    def test_create_template_on_meta_api_error(self):
        request = MagicMock(FILES={})
        mock_response = MagicMock(ok=False, content=b'{"error":{"message":"bad"}}')
        mock_response.json.return_value = {"error": {"message": "Meta rejected template"}}
        with patch("apps.whatsapp.template_services.requests.post", return_value=mock_response):
            with self.assertRaises(ValidationError):
                create_template_on_meta(
                    {"name": "bad_tpl", "language": "en", "category": "MARKETING", "body": "Body"},
                    request,
                )

    @override_settings(WHATSAPP_WABA_ID="waba123", WHATSAPP_ACCESS_TOKEN="token123")
    def test_fetch_meta_templates_success_and_failure(self):
        ok_response = MagicMock(ok=True)
        ok_response.json.return_value = {"data": [{"id": "1", "name": "remote", "language": "en", "status": "APPROVED", "components": []}]}
        with patch("apps.whatsapp.template_services.requests.get", return_value=ok_response):
            templates, error = fetch_meta_templates()
        self.assertIsNone(error)
        self.assertEqual(len(templates), 1)

        bad_response = MagicMock(ok=False)
        bad_response.json.return_value = {"error": {"message": "forbidden"}}
        with patch("apps.whatsapp.template_services.requests.get", return_value=bad_response):
            templates, error = fetch_meta_templates()
        self.assertEqual(error, "forbidden")
        self.assertEqual(templates, [])

    def test_update_template_from_meta_changes_status(self):
        template = WhatsAppTemplate.objects.create(
            name="sync_update",
            category="MARKETING",
            language="en",
            body="Body",
            status="Pending Approval",
            is_deleted=True,
        )
        changed = _update_template_from_meta(
            template,
            {"id": "meta-99", "status": "APPROVED"},
            "Approved",
        )
        template.refresh_from_db()
        self.assertTrue(changed)
        self.assertEqual(template.meta_template_id, "meta-99")
        self.assertFalse(template.is_deleted)

    def test_build_meta_template_media_header_with_file(self):
        upload = SimpleUploadedFile("banner.jpg", b"jpg", content_type="image/jpeg")
        request = MagicMock(FILES={"file": upload})
        with patch(
            "apps.whatsapp.template_services.upload_media_to_meta_resumable",
            return_value="header-handle",
        ):
            components = build_meta_template_components(
                {"header_type": "IMAGE", "body": "Hello"},
                request,
            )
        self.assertEqual(components[0]["example"]["header_handle"], ["header-handle"])

    def test_sync_meta_updates_existing_template(self):
        existing = WhatsAppTemplate.objects.create(
            name="existing_tpl",
            category="MARKETING",
            language="en",
            body="Old body",
            status="Pending Approval",
            meta_template_id="meta-old",
        )
        synced, _ = sync_meta_templates(
            [
                {
                    "id": "meta-old",
                    "name": "existing_tpl",
                    "category": "MARKETING",
                    "language": "en",
                    "status": "APPROVED",
                    "components": [{"type": "BODY", "text": "New body"}],
                }
            ]
        )
        existing.refresh_from_db()
        self.assertEqual(synced, 1)
        self.assertEqual(existing.status, "Approved")


@override_settings(
    ENABLE_WHATSAPP=True,
    WHATSAPP_VERIFY_TOKEN="test-verify-token",
    WHATSAPP_APP_SECRET="",
    WHATSAPP_WABA_ID="waba123",
    WHATSAPP_ACCESS_TOKEN="token123",
    WHATSAPP_PHONE_NUMBER_ID="phone123",
    CELERY_TASK_ALWAYS_EAGER=True,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=TEST_MEDIA_ROOT,
)
class WhatsAppViewCoverageTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="wa-cov@example.com", password="testpass123")
        self.client.force_authenticate(user=self.user)

    def _active_contact(self, phone="919700700700"):
        contact = WhatsAppContact.objects.create(phone_number=phone, name="Active")
        WhatsAppConversation.objects.create(
            contact=contact,
            last_inbound_at=timezone.now(),
            conversation_expires_at=timezone.now() + timedelta(hours=24),
        )
        return contact

    def test_webhook_missing_params(self):
        response = self.client.get("/whatsapp/webhook/")
        self.assertEqual(response.status_code, 400)

    def test_get_or_create_missing_phone(self):
        response = self.client.post("/whatsapp/contacts/get_or_create_by_phone/", {}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_send_template_validation_and_with_file(self):
        contact = WhatsAppContact.objects.create(phone_number="919600600600", name="Tpl")
        response = self.client.post(f"/whatsapp/contacts/{contact.id}/send_template/", {}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        upload = SimpleUploadedFile("hdr.pdf", b"%PDF", content_type="application/pdf")
        with patch("apps.whatsapp.views.send_whatsapp_template.delay"):
            response = self.client.post(
                f"/whatsapp/contacts/{contact.id}/send_template/",
                {"templateName": "hello", "languageCode": "en", "file": upload},
                format="multipart",
            )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_send_message_missing_content(self):
        contact = self._active_contact()
        response = self.client.post(f"/whatsapp/contacts/{contact.id}/send_message/", {}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_send_media_validation_and_video_type(self):
        contact = self._active_contact(phone="919600600601")
        response = self.client.post(f"/whatsapp/contacts/{contact.id}/send_media/", {}, format="multipart")
        self.assertEqual(response.status_code, 400)

        expired = WhatsAppContact.objects.create(phone_number="919600600602", name="Expired")
        WhatsAppConversation.objects.create(contact=expired)
        upload = SimpleUploadedFile("clip.mp4", b"mp4", content_type="video/mp4")
        response = self.client.post(
            f"/whatsapp/contacts/{expired.id}/send_media/",
            {"file": upload},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        active = self._active_contact(phone="919600600603")
        with patch("apps.whatsapp.views.send_whatsapp_media.delay"):
            response = self.client.post(
                f"/whatsapp/contacts/{active.id}/send_media/",
                {"file": upload, "message": "Video note"},
                format="multipart",
            )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_bulk_send_validation_and_upload_error(self):
        response = self.client.post("/whatsapp/contacts/bulk_send/", {"templateName": "hello"}, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        upload = SimpleUploadedFile("hdr.jpg", b"jpg", content_type="image/jpeg")
        with patch("apps.whatsapp.views.upload_bytes_to_meta", return_value=(None, "upload failed")):
            response = self.client.post(
                "/whatsapp/contacts/bulk_send/",
                {
                    "templateName": "hello",
                    "candidate_ids": "[1]",
                    "file": upload,
                },
                format="multipart",
            )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_bulk_send_queue_unavailable(self):
        with patch("apps.whatsapp.views.process_bulk_whatsapp_messages.delay", side_effect=RuntimeError("redis down")):
            response = self.client.post(
                "/whatsapp/contacts/bulk_send/",
                {"templateName": "hello", "candidate_ids": "[1]"},
                format="multipart",
            )
        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)

    def test_template_update_with_json_data_field(self):
        template = WhatsAppTemplate.objects.create(
            name="json_update",
            category="MARKETING",
            language="en",
            body="Before",
            status="DRAFT",
        )
        response = self.client.patch(
            f"/whatsapp/templates/{template.id}/",
            {"data": json.dumps({"body": "After"})},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        template.refresh_from_db()
        self.assertEqual(template.body, "After")

    def test_delete_template_calls_meta(self):
        template = WhatsAppTemplate.objects.create(
            name="meta_delete",
            category="MARKETING",
            language="en",
            body="Body",
            status="Approved",
        )
        delete_response = MagicMock(ok=True)
        with patch("apps.whatsapp.views.requests.delete", return_value=delete_response):
            response = self.client.delete(f"/whatsapp/templates/{template.id}/")
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        template.refresh_from_db()
        self.assertTrue(template.is_deleted)

    def test_sync_meta_error_response(self):
        with patch("apps.whatsapp.views.fetch_meta_templates", return_value=([], "sync failed")):
            response = self.client.post("/whatsapp/templates/sync_meta/")
        self.assertEqual(response.status_code, 400)
