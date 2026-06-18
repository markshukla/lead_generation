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

    def test_sync_attachments_persists_metadata_and_s3_url(self):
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
        self.assertTrue(self.email_log.attachments[0]["stored_path"].startswith("https://"))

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
