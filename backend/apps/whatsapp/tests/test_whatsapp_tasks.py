"""Additional WhatsApp coverage tests for Celery tasks and API edge paths."""

from __future__ import annotations

import os
import tempfile
from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.candidates.models import Candidate
from apps.whatsapp.meta_helpers import (
    begin_outbound_message,
    broadcast_message_status,
    require_credentials,
    upload_bytes_to_meta,
)
from apps.whatsapp.models import WhatsAppContact, WhatsAppConversation, WhatsAppMessage, WhatsAppTemplate
from apps.whatsapp.template_services import (
    TEMP_UPLOAD_PREFIX,
    TEMP_UPLOAD_SUFFIX,
    _cleanup_generated_temp_file,
    build_meta_template_components,
)
from apps.whatsapp.tasks import (
    download_whatsapp_media,
    process_bulk_whatsapp_messages,
    send_whatsapp_interactive,
    send_whatsapp_media,
    send_whatsapp_template,
    send_whatsapp_text,
)

User = get_user_model()
TEST_MEDIA_ROOT = tempfile.mkdtemp(prefix="whatsapp_test_media_")


def _contact(phone="919800700600", name="Task Contact"):
    return WhatsAppContact.objects.create(phone_number=phone, name=name)


def _message(contact, message_id="task-msg-1", **kwargs):
    defaults = {
        "contact": contact,
        "message_id": message_id,
        "direction": "outbound",
        "message_type": "text",
        "status": "queued",
        "content": "Hello",
    }
    defaults.update(kwargs)
    return WhatsAppMessage.objects.create(**defaults)


@override_settings(
    ENABLE_WHATSAPP=True,
    WHATSAPP_PHONE_NUMBER_ID="phone123",
    WHATSAPP_ACCESS_TOKEN="token123",
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=TEST_MEDIA_ROOT,
    CELERY_TASK_ALWAYS_EAGER=True,
)
class WhatsAppSendTaskTests(TestCase):
    def test_send_whatsapp_text_success(self):
        contact = _contact()
        msg = _message(contact, message_id="text-1")
        mock_response = MagicMock(status_code=200)
        mock_response.json.return_value = {"messages": [{"id": "wamid-text"}]}
        with patch("apps.whatsapp.tasks.requests.post", return_value=mock_response):
            send_whatsapp_text.run(msg.id, "Hello there")
        msg.refresh_from_db()
        self.assertEqual(msg.status, "sent")
        self.assertEqual(msg.message_id, "wamid-text")

    def test_send_whatsapp_text_missing_credentials(self):
        contact = _contact(phone="919800700601")
        msg = _message(contact, message_id="text-2")
        with override_settings(WHATSAPP_ACCESS_TOKEN=""):
            send_whatsapp_text.run(msg.id, "Hello")
        msg.refresh_from_db()
        self.assertEqual(msg.status, "failed")

    def test_send_whatsapp_template_success(self):
        contact = _contact(phone="919800700602")
        msg = _message(contact, message_id="tpl-1", message_type="template")
        mock_response = MagicMock(status_code=200)
        mock_response.json.return_value = {"messages": [{"id": "wamid-tpl"}]}
        with patch("apps.whatsapp.tasks.requests.post", return_value=mock_response):
            send_whatsapp_template.run(msg.id, "hello", "en", [])
        msg.refresh_from_db()
        self.assertEqual(msg.status, "sent")

    def test_send_whatsapp_media_without_attachment(self):
        contact = _contact(phone="919800700603")
        msg = _message(contact, message_id="media-1", message_type="document")
        send_whatsapp_media.run(msg.id)
        msg.refresh_from_db()
        self.assertEqual(msg.status, "failed")

    def test_send_whatsapp_media_success(self):
        contact = _contact(phone="919800700604")
        msg = _message(contact, message_id="media-2", message_type="document")
        upload = SimpleUploadedFile("doc.txt", b"hello", content_type="text/plain")
        msg.attachment.save("doc.txt", upload, save=True)
        msg.attachment_name = "doc.txt"
        msg.save()
        post_response = MagicMock(status_code=200)
        post_response.json.return_value = {"messages": [{"id": "wamid-media"}]}
        upload_response = MagicMock(status_code=200)
        upload_response.json.return_value = {"id": "media-id-1"}
        with patch("apps.whatsapp.tasks.requests.post", side_effect=[upload_response, post_response]):
            send_whatsapp_media.run(msg.id)
        msg.refresh_from_db()
        self.assertEqual(msg.status, "sent")

    @override_settings(
        USE_S3=False,
        USE_LOCAL_MEDIA=False,
        DEFAULT_FILE_STORAGE="core.storage.supabase_storage.SupabaseStorage",
        SUPABASE_URL="https://project.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY="service-role-key",
        SUPABASE_STORAGE_BUCKET="test-bucket",
    )
    def test_send_whatsapp_media_reads_attachment_via_storage_backend(self):
        contact = _contact(phone="919800700611")
        msg = _message(contact, message_id="media-3", message_type="document")
        msg.attachment.name = "whatsapp_media/2026/08/19/test_doc.pdf"
        msg.attachment_name = "test_doc.pdf"
        msg.save(update_fields=["attachment", "attachment_name"])

        post_response = MagicMock(status_code=200)
        post_response.json.return_value = {"messages": [{"id": "wamid-media-3"}]}
        upload_response = MagicMock(status_code=200)
        upload_response.json.return_value = {"id": "media-id-3"}

        with patch("core.supabase_helper.download_file", return_value=b"pdf-bytes") as mock_download:
            with patch("apps.whatsapp.tasks.requests.post", side_effect=[upload_response, post_response]):
                send_whatsapp_media.run(msg.id)

        mock_download.assert_called_once()
        msg.refresh_from_db()
        self.assertEqual(msg.status, "sent")

    def test_send_whatsapp_interactive_success(self):
        contact = _contact(phone="919800700605")
        msg = _message(contact, message_id="interactive-1", message_type="interactive")
        mock_response = MagicMock(status_code=200)
        mock_response.json.return_value = {"messages": [{"id": "wamid-int"}]}
        with patch("apps.whatsapp.tasks.requests.post", return_value=mock_response):
            send_whatsapp_interactive.run(msg.id, {"type": "button", "body": {"text": "Pick"}})
        msg.refresh_from_db()
        self.assertEqual(msg.status, "sent")

    def test_download_whatsapp_media_success(self):
        contact = _contact(phone="919800700606")
        msg = _message(contact, message_id="dl-1", message_type="image")
        url_response = MagicMock(ok=True)
        url_response.json.return_value = {"url": "https://example.com/media.bin"}
        media_response = MagicMock(ok=True, content=b"binary")
        with patch("apps.whatsapp.tasks.requests.get", side_effect=[url_response, media_response]):
            download_whatsapp_media.run(msg.id, "meta-media-id", "image/jpeg")
        msg.refresh_from_db()
        self.assertTrue(msg.attachment_name)

    def test_process_bulk_whatsapp_messages(self):
        user = User.objects.create_user(email="bulk@example.com", password="pass12345")
        candidate = Candidate.objects.create(
            user=user,
            full_name="Bulk Candidate",
            primary_email="bulk@example.com",
            phone="919700600500",
        )
        with patch("apps.whatsapp.tasks.send_whatsapp_template.delay") as delay:
            process_bulk_whatsapp_messages([candidate.id], "hello", "en", [], None, None)
        delay.assert_called_once()
        self.assertTrue(WhatsAppContact.objects.filter(phone_number="919700600500").exists())

    def test_send_whatsapp_template_with_attachment_upload(self):
        contact = _contact(phone="919800700609")
        msg = _message(contact, message_id="tpl-att-1", message_type="template")
        upload = SimpleUploadedFile("header.pdf", b"%PDF", content_type="application/pdf")
        msg.attachment.save("header.pdf", upload, save=True)
        msg.attachment_name = "header.pdf"
        msg.save()
        upload_response = MagicMock(status_code=200)
        upload_response.json.return_value = {"id": "hdr-media"}
        send_response = MagicMock(status_code=200)
        send_response.json.return_value = {"messages": [{"id": "wamid-att"}]}
        with patch("apps.whatsapp.tasks.requests.post", side_effect=[upload_response, send_response]):
            send_whatsapp_template.run(msg.id, "hello", "en", [])
        msg.refresh_from_db()
        self.assertEqual(msg.status, "sent")

    def test_send_whatsapp_template_upload_failure(self):
        contact = _contact(phone="919800700610")
        msg = _message(contact, message_id="tpl-att-2", message_type="template")
        upload = SimpleUploadedFile("header.pdf", b"%PDF", content_type="application/pdf")
        msg.attachment.save("header.pdf", upload, save=True)
        msg.attachment_name = "header.pdf"
        msg.save()
        upload_response = MagicMock(status_code=400)
        upload_response.json.return_value = {"error": {"message": "upload failed"}}
        with patch("apps.whatsapp.tasks.requests.post", return_value=upload_response):
            send_whatsapp_template.run(msg.id, "hello", "en", [])
        msg.refresh_from_db()
        self.assertEqual(msg.status, "failed")


class WhatsAppMetaHelperTaskTests(TestCase):
    def test_begin_outbound_message_and_require_credentials(self):
        contact = _contact(phone="919800700607")
        msg = _message(contact, message_id="helper-1", status="queued")
        loaded = begin_outbound_message(msg.id)
        self.assertEqual(loaded.status, "processing")
        with override_settings(WHATSAPP_PHONE_NUMBER_ID="p", WHATSAPP_ACCESS_TOKEN="t"):
            creds = require_credentials(loaded)
        self.assertEqual(creds, ("p", "t"))

    def test_upload_bytes_to_meta(self):
        upload_response = MagicMock(status_code=200)
        upload_response.json.return_value = {"id": "uploaded-id"}
        with patch("apps.whatsapp.meta_helpers.requests.post", return_value=upload_response):
            result, error = upload_bytes_to_meta("phone", "token", b"abc", "file.txt", "text/plain")
        self.assertIsNone(error)
        self.assertEqual(result["id"], "uploaded-id")

    def test_broadcast_message_status(self):
        contact = _contact(phone="919800700608")
        msg = _message(contact, message_id="helper-2", status="failed", error_reason="x")
        with patch("apps.whatsapp.meta_helpers.safe_group_send") as send:
            broadcast_message_status(msg)
        send.assert_called_once()

    def test_cleanup_generated_temp_file_removes_only_app_generated_file(self):
        with tempfile.NamedTemporaryFile(
            delete=False,
            dir=tempfile.gettempdir(),
            prefix=TEMP_UPLOAD_PREFIX,
            suffix=TEMP_UPLOAD_SUFFIX,
        ) as tmp:
            tmp.write(b"temp")
            tmp_path = tmp.name

        self.assertTrue(os.path.exists(tmp_path))
        _cleanup_generated_temp_file(tmp_path)
        self.assertFalse(os.path.exists(tmp_path))

    def test_cleanup_generated_temp_file_refuses_unverified_path(self):
        with tempfile.NamedTemporaryFile(delete=False, suffix=TEMP_UPLOAD_SUFFIX) as tmp:
            tmp.write(b"temp")
            tmp_path = tmp.name

        try:
            self.assertTrue(os.path.exists(tmp_path))
            _cleanup_generated_temp_file(tmp_path)
            self.assertTrue(os.path.exists(tmp_path))
        finally:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)


@override_settings(
    ENABLE_WHATSAPP=True,
    WHATSAPP_VERIFY_TOKEN="test-verify-token",
    WHATSAPP_APP_SECRET="",
    CELERY_TASK_ALWAYS_EAGER=True,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=TEST_MEDIA_ROOT,
)
class WhatsAppViewExtendedTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="wa-ext@example.com", password="testpass123")
        self.client.force_authenticate(user=self.user)

    def _active_contact(self, phone="919900800700"):
        contact = WhatsAppContact.objects.create(phone_number=phone, name="Active")
        WhatsAppConversation.objects.create(
            contact=contact,
            last_inbound_at=timezone.now(),
            conversation_expires_at=timezone.now() + timedelta(hours=24),
        )
        return contact

    def test_send_message_with_active_window(self):
        contact = self._active_contact()
        with patch("apps.whatsapp.views.send_whatsapp_text.delay") as delay:
            response = self.client.post(
                f"/whatsapp/contacts/{contact.id}/send_message/",
                {"message": "Within window"},
                format="json",
            )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        delay.assert_called_once()

    def test_send_media_with_active_window(self):
        contact = self._active_contact(phone="919900800701")
        upload = SimpleUploadedFile("pic.png", b"png-bytes", content_type="image/png")
        with patch("django.db.transaction.on_commit", side_effect=lambda func: func()):
            with patch("apps.whatsapp.views.send_whatsapp_media.delay") as delay:
                response = self.client.post(
                    f"/whatsapp/contacts/{contact.id}/send_media/",
                    {"file": upload, "message": "Photo"},
                    format="multipart",
                )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        delay.assert_called_once()

    @override_settings(WHATSAPP_PHONE_NUMBER_ID="", WHATSAPP_ACCESS_TOKEN="")
    def test_bulk_send_queues_without_media(self):
        user = User.objects.create_user(email="bulk-view@example.com", password="testpass123")
        candidate = Candidate.objects.create(
            user=user,
            full_name="Bulk View",
            primary_email="bulk-view@example.com",
            phone="919600500400",
        )
        with patch("apps.whatsapp.views.process_bulk_whatsapp_messages.delay") as delay:
            response = self.client.post(
                "/whatsapp/contacts/bulk_send/",
                {
                    "templateName": "hello",
                    "languageCode": "en",
                    "candidate_ids": f"[{candidate.id}]",
                    "components": "[]",
                },
                format="multipart",
            )
        self.assertEqual(response.status_code, status.HTTP_202_ACCEPTED)
        delay.assert_called_once()

    def test_webhook_rejects_bad_verify_token(self):
        response = self.client.get(
            "/whatsapp/webhook/",
            {"hub.mode": "subscribe", "hub.verify_token": "wrong", "hub.challenge": "1"},
        )
        self.assertEqual(response.status_code, 403)

    @override_settings(WHATSAPP_WABA_ID="", WHATSAPP_ACCESS_TOKEN="")
    def test_delete_template_soft_deletes_locally(self):
        template = WhatsAppTemplate.objects.create(
            name="delete_me",
            category="MARKETING",
            language="en",
            body="Body",
            status="DRAFT",
        )
        response = self.client.delete(f"/whatsapp/templates/{template.id}/")
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        template.refresh_from_db()
        self.assertTrue(template.is_deleted)

    def test_contact_search(self):
        WhatsAppContact.objects.create(phone_number="919500400300", name="Searchable Person")
        response = self.client.get("/whatsapp/contacts/?search=Searchable")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(len(response.json()), 1)

    @override_settings(WHATSAPP_PHONE_NUMBER_ID="phone123", WHATSAPP_ACCESS_TOKEN="token123")
    def test_bulk_send_with_uploaded_file(self):
        user = User.objects.create_user(email="bulk-file@example.com", password="testpass123")
        candidate = Candidate.objects.create(
            user=user,
            full_name="Bulk File",
            primary_email="bulk-file@example.com",
            phone="919600500401",
        )
        upload = SimpleUploadedFile("header.jpg", b"jpg", content_type="image/jpeg")
        upload_response = MagicMock(status_code=200)
        upload_response.json.return_value = {"id": "bulk-media-id"}
        with patch("apps.whatsapp.views.upload_bytes_to_meta", return_value=({"id": "bulk-media-id", "component_type": "image", "mime_type": "image/jpeg"}, None)):
            with patch("apps.whatsapp.views.process_bulk_whatsapp_messages.delay") as delay:
                response = self.client.post(
                    "/whatsapp/contacts/bulk_send/",
                    {
                        "templateName": "hello",
                        "languageCode": "en",
                        "candidate_ids": f"[{candidate.id}]",
                        "components": "[]",
                        "file": upload,
                    },
                    format="multipart",
                )
        self.assertEqual(response.status_code, status.HTTP_202_ACCEPTED)
        delay.assert_called_once()

    @override_settings(WHATSAPP_APP_SECRET="secret123")
    def test_webhook_rejects_invalid_signature(self):
        response = self.client.post(
            "/whatsapp/webhook/",
            {"entry": []},
            format="json",
            HTTP_X_HUB_SIGNATURE_256="sha256=deadbeef",
        )
        self.assertEqual(response.status_code, 403)

    def test_build_meta_template_text_header(self):
        request = MagicMock(FILES={})
        components = build_meta_template_components(
            {
                "header_type": "TEXT",
                "header_content": "Welcome",
                "body": "Body",
            },
            request,
        )
        self.assertEqual(components[0]["type"], "HEADER")
        self.assertEqual(components[0]["text"], "Welcome")
