"""Document text extraction regression tests (PDF, DOCX, TXT)."""

from __future__ import annotations

import tempfile
from io import BytesIO
from unittest import mock

from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from django.test import SimpleTestCase

from core.parsing.utils import extract_document_text

try:
    from docx import Document
except ImportError:
    Document = None  # type: ignore

try:
    from pypdf import PdfWriter
except ImportError:
    PdfWriter = None  # type: ignore


def _save_docx(build) -> BytesIO:
    if Document is None:
        raise RuntimeError("python-docx not installed")
    doc = Document()
    build(doc)
    buffer = BytesIO()
    doc.save(buffer)
    buffer.seek(0)
    buffer.name = "sample.docx"
    return buffer


def _minimal_text_pdf() -> BytesIO:
    if PdfWriter is None:
        raise RuntimeError("pypdf not installed")
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buffer = BytesIO()
    writer.write(buffer)
    buffer.seek(0)
    buffer.name = "blank.pdf"
    return buffer


class DocxExtractionTests(SimpleTestCase):
    def test_paragraph_only_docx(self):
        stream = _save_docx(lambda doc: doc.add_paragraph("Paragraph-only resume body " + ("x" * 40)))

        text = extract_document_text(stream)
        self.assertIn("Paragraph-only resume body", text)

    def test_table_only_docx(self):
        def build(doc):
            table = doc.add_table(rows=2, cols=2)
            table.cell(0, 0).text = "Skill"
            table.cell(0, 1).text = "Python Developer"
            table.cell(1, 0).text = "Experience"
            table.cell(1, 1).text = "Eight years"

        text = extract_document_text(_save_docx(build))
        self.assertIn("Python Developer", text)
        self.assertIn("Eight years", text)

    def test_paragraph_plus_table_docx(self):
        def build(doc):
            doc.add_paragraph("Header paragraph")
            table = doc.add_table(rows=1, cols=2)
            table.cell(0, 0).text = "Company"
            table.cell(0, 1).text = "Acme Corp"

        text = extract_document_text(_save_docx(build))
        self.assertIn("Header paragraph", text)
        self.assertIn("Acme Corp", text)

    def test_multiple_tables_docx(self):
        def build(doc):
            for label in ("FirstTable", "SecondTable"):
                table = doc.add_table(rows=1, cols=1)
                table.cell(0, 0).text = label

        text = extract_document_text(_save_docx(build))
        self.assertIn("FirstTable", text)
        self.assertIn("SecondTable", text)

    def test_nested_table_docx(self):
        def build(doc):
            table = doc.add_table(rows=1, cols=1)
            cell = table.cell(0, 0)
            cell.text = "Outer"
            nested = cell.add_table(rows=1, cols=1)
            nested.cell(0, 0).text = "NestedValue"

        text = extract_document_text(_save_docx(build))
        self.assertIn("Outer", text)
        self.assertIn("NestedValue", text)

    def test_empty_docx(self):
        text = extract_document_text(_save_docx(lambda _doc: None))
        self.assertEqual(text.strip(), "")


class PdfTxtExtractionTests(SimpleTestCase):
    def test_blank_pdf_returns_empty_text(self):
        text = extract_document_text(_minimal_text_pdf())
        self.assertEqual(text.strip(), "")

    def test_txt_utf8_extraction(self):
        stream = BytesIO("Résumé content with accents".encode("utf-8"))
        stream.name = "resume.txt"
        text = extract_document_text(stream)
        self.assertIn("Résumé", text)

    def test_txt_latin1_fallback(self):
        stream = BytesIO("Caf\xe9 skills".encode("latin-1"))
        stream.name = "resume.txt"
        text = extract_document_text(stream)
        self.assertIn("Caf", text)

    @mock.patch("pdfplumber.open")
    def test_text_pdf_uses_pdfplumber_output(self, mock_pdf_open):
        page = mock.Mock()
        page.extract_text.return_value = "Multi-page line one"
        pdf = mock.Mock()
        pdf.pages = [page, page]
        mock_pdf_open.return_value.__enter__.return_value = pdf

        stream = BytesIO(b"%PDF fake")
        stream.name = "resume.pdf"
        text = extract_document_text(stream)
        self.assertIn("Multi-page line one", text)
        self.assertEqual(text.count("Multi-page line one"), 2)


class DocxFilesystemRegressionTests(SimpleTestCase):
    """Extract DOCX via storage.open path (ATS file-field lifecycle)."""

    def test_table_docx_via_storage_open(self):
        if Document is None:
            self.skipTest("python-docx not installed")

        def build(doc):
            table = doc.add_table(rows=1, cols=1)
            table.cell(0, 0).text = "StorageTableMarker " + ("t" * 50)

        with tempfile.TemporaryDirectory() as media_root:
            storage = FileSystemStorage(location=media_root)
            buffer = BytesIO()
            doc = Document()
            build(doc)
            doc.save(buffer)
            buffer.seek(0)
            name = storage.save("resumes/table-only.docx", ContentFile(buffer.getvalue()))

            with storage.open(name, "rb") as stream:
                stream.name = name
                text = extract_document_text(stream)
            self.assertIn("StorageTableMarker", text)