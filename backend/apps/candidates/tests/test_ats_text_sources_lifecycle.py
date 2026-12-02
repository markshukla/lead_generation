"""ATS resume text source lifecycle and persistence regression tests."""

from __future__ import annotations

import tempfile
from io import BytesIO
from unittest import mock

from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from django.test import SimpleTestCase, TestCase, override_settings

from apps.candidates.ats import errors as ats_errors
from apps.candidates.ats.text_sources import (
    _extract_text_from_file_field,
    extract_and_persist_resume_raw_text,
    resolve_resume_text,
    sync_candidate_resume_text,
)
from apps.candidates.models import Candidate
from core.parsing.exceptions import UnsupportedDocumentError

try:
    from docx import Document
except ImportError:
    Document = None


TEST_MEDIA_ROOT = tempfile.mkdtemp(prefix="ats-text-lifecycle-media-")


def _table_docx_content() -> bytes:
    if Document is None:
        raise RuntimeError("python-docx not installed")
    doc = Document()
    table = doc.add_table(rows=1, cols=1)
    table.cell(0, 0).text = "LifecycleTable " + ("x" * 120)
    buffer = BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


def _closed_fieldfile_mock(storage, name: str) -> mock.Mock:
    """Simulate Django FieldFile that refuses reopen after first close."""
    field = mock.Mock()
    field.name = name
    field.storage = storage
    closed = {"value": False}

    def open_side_effect(mode="rb"):
        if closed["value"]:
            raise ValueError("The file cannot be reopened.")
        return storage.open(name, mode)

    def close_side_effect():
        closed["value"] = True

    field.open = mock.Mock(side_effect=open_side_effect)
    field.close = mock.Mock(side_effect=close_side_effect)
    return field


@override_settings(
    USE_S3=False,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=TEST_MEDIA_ROOT,
)
class AtsTextSourceLifecycleTests(TestCase):
    def test_repeated_extraction_uses_fresh_storage_stream(self):
        if Document is None:
            self.skipTest("python-docx not installed")

        candidate = Candidate.objects.create(
            primary_email="lifecycle@example.com",
            full_name="Lifecycle",
        )
        storage = FileSystemStorage(location=TEST_MEDIA_ROOT)
        name = storage.save("resumes/lifecycle.docx", ContentFile(_table_docx_content()))
        candidate.resume.name = name
        candidate.resume.storage = storage
        candidate.save(update_fields=["resume"])

        field = _closed_fieldfile_mock(storage, name)
        candidate.resume = field

        text1, _, _ = _extract_text_from_file_field(
            candidate.resume,
            supported_extensions=frozenset({".pdf", ".docx", ".txt"}),
            resource_label="resume",
        )
        text2, _, details2 = _extract_text_from_file_field(
            candidate.resume,
            supported_extensions=frozenset({".pdf", ".docx", ".txt"}),
            resource_label="resume",
        )

        self.assertIn("LifecycleTable", text1 or "")
        self.assertIn("LifecycleTable", text2 or "")
        self.assertNotIn("cannot be reopened", (details2.get("extraction_error") or "").lower())

    def test_cached_extraction_avoids_second_storage_open(self):
        storage = FileSystemStorage(location=TEST_MEDIA_ROOT)
        name = storage.save("resumes/blank-once.txt", ContentFile(b"   "))
        field = mock.Mock()
        field.name = name
        field.storage = storage
        field.open = mock.Mock()
        field.close = mock.Mock()
        candidate = Candidate(primary_email="one-read@example.com", full_name="One Read")
        candidate.resume = field

        open_calls: list[str] = []
        real_open = storage.open

        def counted_open(key, mode="rb"):
            open_calls.append(key)
            return real_open(key, mode)

        with mock.patch.object(storage, "open", side_effect=counted_open):
            _text, code, _details = extract_and_persist_resume_raw_text(candidate)

        self.assertEqual(len(open_calls), 1)
        self.assertEqual(code, ats_errors.RESUME_TEXT_EMPTY)

    def test_extract_and_persist_does_not_reopen_closed_field(self):
        if Document is None:
            self.skipTest("python-docx not installed")

        candidate = Candidate(primary_email="cache@example.com", full_name="Cache")
        storage = FileSystemStorage(location=TEST_MEDIA_ROOT)
        name = storage.save("resumes/cache.docx", ContentFile(_table_docx_content()))
        field = _closed_fieldfile_mock(storage, name)
        candidate.resume = field

        _text, code, details = extract_and_persist_resume_raw_text(candidate)
        self.assertIsNone(code)
        self.assertIn("LifecycleTable", candidate.resume_raw_text or "")
        self.assertEqual(details.get("source"), "resume_raw_text")
        self.assertNotIn("cannot be reopened", str(details.get("extraction_error") or "").lower())

    def test_empty_extraction_distinguishes_from_storage_missing(self):
        storage = FileSystemStorage(location=TEST_MEDIA_ROOT)
        name = storage.save("resumes/blank.txt", ContentFile(b"   "))
        field = mock.Mock()
        field.name = name
        field.storage = storage
        field.open = mock.Mock(side_effect=lambda _mode: storage.open(name, "rb"))
        field.close = mock.Mock()

        _text, _parser, details = _extract_text_from_file_field(
            field,
            supported_extensions=frozenset({".txt"}),
            resource_label="resume",
        )
        self.assertFalse(details.get("storage_missing"))
        self.assertEqual(details.get("extracted_text_length"), 0)

    def test_storage_missing_reported_separately(self):
        storage = FileSystemStorage(location=TEST_MEDIA_ROOT)
        field = mock.Mock()
        field.name = "resumes/missing.docx"
        field.storage = storage
        storage.exists = mock.Mock(return_value=False)

        _text, _parser, details = _extract_text_from_file_field(
            field,
            supported_extensions=frozenset({".docx"}),
            resource_label="resume",
        )
        self.assertTrue(details.get("storage_missing"))

    def test_ordinary_extraction_failure_does_not_clear_persisted_raw_text(self):
        candidate = Candidate.objects.create(
            primary_email="keep-raw@example.com",
            full_name="Keep Raw",
            resume_raw_text="Previously persisted resume text " + ("y" * 100),
        )
        storage = FileSystemStorage(location=TEST_MEDIA_ROOT)
        name = storage.save("resumes/empty.docx", ContentFile(b"not-a-docx"))
        field = mock.Mock()
        field.name = name
        field.storage = storage
        field.open = mock.Mock(side_effect=lambda _mode: storage.open(name, "rb"))
        field.close = mock.Mock()
        candidate.resume = field

        outcome = sync_candidate_resume_text(candidate, force_from_file=False)
        candidate.refresh_from_db()
        self.assertEqual(outcome.get("status"), "extraction_failed_no_text")
        self.assertIn("Previously persisted", candidate.resume_raw_text or "")

    def test_fieldfile_fallback_when_storage_has_no_open(self):
        storage = FileSystemStorage(location=TEST_MEDIA_ROOT)
        name = storage.save("resumes/fallback.txt", ContentFile(b"Fallback stream text " + (b"x" * 80)))
        stream = storage.open(name, "rb")
        field = mock.Mock()
        field.name = name
        bare_storage = mock.Mock(spec=["exists"])
        bare_storage.exists = mock.Mock(return_value=True)
        field.storage = bare_storage
        field.open = mock.Mock()
        field.close = mock.Mock()
        field.read = stream.read
        field.seek = stream.seek

        text, parser, _details = _extract_text_from_file_field(
            field,
            supported_extensions=frozenset({".txt"}),
            resource_label="resume",
        )
        field.open.assert_called_once_with("rb")
        field.close.assert_called_once()
        self.assertEqual(parser, "text/plain")
        self.assertIn("Fallback stream text", text or "")

    def test_storage_stream_without_name_gets_extension(self):
        storage = FileSystemStorage(location=TEST_MEDIA_ROOT)
        name = storage.save("resumes/named.docx", ContentFile(_table_docx_content()))
        field = mock.Mock()
        field.name = name
        field.storage = storage
        original_open = storage.open

        def open_without_stream_name(key, mode="rb"):
            return BytesIO(original_open(key, mode).read())

        with mock.patch.object(storage, "open", side_effect=open_without_stream_name):
            text, parser, details = _extract_text_from_file_field(
                field,
                supported_extensions=frozenset({".docx"}),
                resource_label="resume",
            )
        self.assertEqual(parser, "python-docx")
        self.assertEqual(details.get("file_extension"), ".docx")
        self.assertIn("LifecycleTable", text or "")

    @mock.patch("apps.candidates.ats.text_sources.extract_document_text")
    def test_storage_stream_closed_after_extraction_error(self, mock_extract):
        mock_extract.side_effect = UnsupportedDocumentError("broken")

        storage = FileSystemStorage(location=TEST_MEDIA_ROOT)
        name = storage.save("resumes/broken.pdf", ContentFile(b"%PDF-1.4"))
        field = mock.Mock()
        field.name = name
        field.storage = storage
        closed = {"called": False}
        real_open = storage.open

        class TrackingStream:
            def __init__(self, inner):
                self._inner = inner
                self.name = name

            def read(self, *args, **kwargs):
                return self._inner.read(*args, **kwargs)

            def seek(self, *args, **kwargs):
                return self._inner.seek(*args, **kwargs)

            def close(self):
                closed["called"] = True
                self._inner.close()

            def __enter__(self):
                return self

            def __exit__(self, *args):
                self.close()

        def tracking_open(key, mode="rb"):
            return TrackingStream(real_open(key, mode))

        with mock.patch.object(storage, "open", side_effect=tracking_open):
            _text, _parser, details = _extract_text_from_file_field(
                field,
                supported_extensions=frozenset({".pdf"}),
                resource_label="resume",
            )
        self.assertTrue(closed["called"])
        self.assertIn("broken", details.get("extraction_error") or "")

    def test_force_from_file_clears_raw_when_extraction_fails(self):
        candidate = Candidate.objects.create(
            primary_email="force-clear@example.com",
            full_name="Force Clear",
            resume_raw_text="Old text " + ("z" * 100),
        )
        storage = FileSystemStorage(location=TEST_MEDIA_ROOT)
        name = storage.save("resumes/blank.txt", ContentFile(b"   "))
        field = mock.Mock()
        field.name = name
        field.storage = storage
        field.open = mock.Mock(side_effect=lambda _mode: storage.open(name, "rb"))
        field.close = mock.Mock()
        candidate.resume = field

        outcome = sync_candidate_resume_text(candidate, force_from_file=True)
        candidate.refresh_from_db()
        self.assertEqual(outcome.get("status"), "extraction_failed_no_text")
        self.assertFalse((candidate.resume_raw_text or "").strip())


class ResumeTextFromFileExtractionTests(SimpleTestCase):
    def test_whitespace_only_cached_text_classified_as_empty(self):
        candidate = Candidate(
            primary_email="ws@example.com",
            full_name="Whitespace",
            skills=["Python"],
            current_location="Bangalore",
        )
        candidate.resume = mock.Mock(name="resumes/ws.txt")
        _text, code, details = resolve_resume_text(
            candidate,
            cached_file_extraction=(
                "   \n\t  ",
                {"file_name": "resumes/ws.txt", "extracted_text_length": 0},
            ),
        )
        self.assertIsNone(_text)
        self.assertEqual(code, ats_errors.RESUME_TEXT_EMPTY)
        self.assertEqual(details.get("source"), "resume_file_extraction")


class AtsIntegrationExtractionVsGeminiTests(SimpleTestCase):
    def test_gemini_failure_code_distinct_from_extraction(self):
        self.assertNotEqual(ats_errors.GEMINI_INTERNAL_ERROR, ats_errors.RESUME_TEXT_EXTRACTION_FAILED)

    @mock.patch("apps.candidates.ats.llm_scoring.llm_scoring_service")
    @mock.patch("apps.candidates.ats.scoring.extract_and_persist_jd_raw_text")
    @mock.patch("apps.candidates.ats.scoring.extract_and_persist_resume_raw_text")
    def test_scoring_uses_extraction_before_llm(self, mock_extract, mock_jd, mock_llm_svc):
        from apps.candidates.ats.scoring import calculate_job_match_ats_score
        from apps.jobs.models import JobDescription

        mock_extract.return_value = ("Resume body " + ("r" * 100), None, {"source": "resume_raw_text"})
        mock_jd.return_value = ("JD " + ("j" * 80), None, {"source": "jd_raw_text"})
        mock_llm_svc.score_resume_against_jd.return_value = ats_errors.build_ats_error_feedback(
            ats_errors.GEMINI_INTERNAL_ERROR,
            candidate_id=None,
            job_id=None,
        )

        candidate = Candidate(primary_email="ats@example.com", full_name="ATS")
        job = JobDescription(client_job_id=99, client_job_designation="Engineer", jd_raw_text="JD " + ("j" * 80))
        score, feedback = calculate_job_match_ats_score(candidate, job)
        mock_extract.assert_called_once()
        mock_llm_svc.score_resume_against_jd.assert_called_once()
        self.assertEqual(score, 0)
        self.assertEqual(feedback.get("code"), ats_errors.GEMINI_INTERNAL_ERROR)