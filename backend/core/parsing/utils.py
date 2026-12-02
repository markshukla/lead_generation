"""Shared text normalization, document extraction, and field helpers."""

from __future__ import annotations

import html
import os
import re
from typing import Any, Callable

from docx import Document
from docx.document import Document as DocxDocument
from docx.oxml.table import CT_Tbl
from docx.oxml.text.paragraph import CT_P
from docx.table import Table, _Cell
from docx.text.paragraph import Paragraph
from pypdf import PdfReader

from core.parsing.exceptions import UnsupportedDocumentError

TEXT_EXTRACTORS: dict[str, Callable[[Any], str]] = {}


def register_text_extractor(extension: str) -> Callable[[Callable[[Any], str]], Callable[[Any], str]]:
    def decorator(func: Callable[[Any], str]) -> Callable[[Any], str]:
        TEXT_EXTRACTORS[extension.lower()] = func
        return func

    return decorator


def get_extension(filename: str | None) -> str:
    return os.path.splitext((filename or "").lower())[1]


def clean_text(value: Any, *, max_len: int) -> str | None:
    if value is None:
        return None
    cleaned = " ".join(str(value).strip().split())
    if not cleaned:
        return None
    return cleaned[:max_len]


def dedupe_preserving_order(items: list[str]) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    for item in items:
        key = item.lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(item)
    return out


def normalize_line_endings(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n")


def is_populated(value: Any) -> bool:
    if value is None:
        return False
    if isinstance(value, (str, list, tuple, dict)):
        return bool(value)
    return True


def meaningful_lines(text: str) -> list[str]:
    lines: list[str] = []
    for raw in text.splitlines():
        line = " ".join(raw.strip().split())
        if line:
            lines.append(line)
    return lines


def normalize_string_list(
    value: Any,
    *,
    max_items: int = 25,
    max_len: int = 255,
) -> list[str]:
    if not value:
        return []
    cleaned: list[str] = []
    seen: set[str] = set()
    for raw in value:
        item = clean_text(raw, max_len=max_len)
        if not item:
            continue
        key = item.lower()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append(item)
        if len(cleaned) >= max_items:
            break
    return cleaned


def normalize_html_text(raw: str) -> str:
    """Strip basic HTML from rich-text pastes; normalize line endings."""
    if not raw:
        return ""
    s = str(raw).strip()
    if "<" in s and ">" in s:
        s = re.sub(r"<script[^>]*>.*?</script>", "", s, flags=re.DOTALL | re.IGNORECASE)
        s = re.sub(r"<style[^>]*>.*?</style>", "", s, flags=re.DOTALL | re.IGNORECASE)
        s = re.sub(r"<br\s*/?>", "\n", s, flags=re.IGNORECASE)
        s = re.sub(r"</p\s*>", "\n", s, flags=re.IGNORECASE)
        s = re.sub(r"<[^>]+>", " ", s)
        s = html.unescape(s)
    s = normalize_line_endings(s)
    lines = [" ".join(line.split()) for line in s.split("\n")]
    return "\n".join(lines).strip()


def extract_labeled_value(text: str, labels: list[str], *, max_len: int) -> str | None:
    for label in labels:
        label_pattern = re.escape(label).replace("\\ ", r"\s+")
        pattern = re.compile(rf"(?im)^\s*{label_pattern}\s*[:\-]\s*(.+?)\s*$")
        match = pattern.search(text)
        if match:
            cleaned = clean_text(match.group(1), max_len=max_len)
            if cleaned:
                return cleaned
    return None


def field_confidence(fields: dict, important_keys: list[str]) -> float:
    if not important_keys:
        return 0.0
    score = sum(1 for key in important_keys if is_populated(fields.get(key))) / len(important_keys)
    return round(min(1.0, score), 2)


@register_text_extractor(".pdf")
def _extract_pdf_text(uploaded_file) -> str:
    try:
        import pdfplumber  # noqa: WPS433

        uploaded_file.seek(0)
        with pdfplumber.open(uploaded_file) as pdf:
            parts = [page.extract_text() or "" for page in pdf.pages]
        text = "\n".join(parts).strip()
        if text:
            return text
    except Exception:
        pass

    try:
        uploaded_file.seek(0)
    except Exception:
        pass
    reader = PdfReader(uploaded_file)
    return "\n".join(page.extract_text() or "" for page in reader.pages)


def _iter_docx_block_items(parent: DocxDocument | _Cell):
    """Yield paragraphs and tables in document order (supports nested tables in cells)."""
    if isinstance(parent, DocxDocument):
        parent_elm = parent.element.body
    elif isinstance(parent, _Cell):
        parent_elm = parent._tc
    else:
        return
    for child in parent_elm.iterchildren():
        if isinstance(child, CT_P):
            yield Paragraph(child, parent)
        elif isinstance(child, CT_Tbl):
            yield Table(child, parent)


def _docx_block_container_text(container: DocxDocument | _Cell) -> str:
    parts: list[str] = []
    for block in _iter_docx_block_items(container):
        if isinstance(block, Paragraph):
            text = block.text.strip()
            if text:
                parts.append(text)
        else:
            table_text = _docx_table_plain_text(block)
            if table_text:
                parts.append(table_text)
    return "\n".join(parts)


def _docx_table_plain_text(table: Table) -> str:
    row_parts: list[str] = []
    for row in table.rows:
        cell_parts: list[str] = []
        for cell in row.cells:
            cell_text = _docx_block_container_text(cell)
            if cell_text:
                cell_parts.append(cell_text.replace("\n", " "))
        if cell_parts:
            row_parts.append(" | ".join(cell_parts))
    return "\n".join(row_parts)


@register_text_extractor(".docx")
def _extract_docx_text(uploaded_file) -> str:
    document = Document(uploaded_file)
    return _docx_block_container_text(document)


@register_text_extractor(".txt")
def _extract_txt_text(uploaded_file) -> str:
    raw = uploaded_file.read()
    if isinstance(raw, bytes):
        for encoding in ("utf-8", "utf-8-sig", "latin-1"):
            try:
                return raw.decode(encoding)
            except UnicodeDecodeError:
                continue
        return raw.decode("utf-8", errors="ignore")
    return str(raw)


def extract_document_text(
    uploaded_file,
    *,
    supported_extensions: frozenset[str] | None = None,
    unsupported_message: str = "Unsupported document format.",
) -> str:
    extension = get_extension(getattr(uploaded_file, "name", None))
    if supported_extensions is not None and extension not in supported_extensions:
        raise UnsupportedDocumentError(unsupported_message)

    extractor = TEXT_EXTRACTORS.get(extension)
    if extractor is None:
        raise UnsupportedDocumentError(unsupported_message)

    try:
        uploaded_file.seek(0)
        return extractor(uploaded_file)
    except UnsupportedDocumentError:
        raise
    except Exception as exc:
        raise UnsupportedDocumentError("We could not read this document for parsing.") from exc
    finally:
        try:
            uploaded_file.seek(0)
        except Exception:
            pass
