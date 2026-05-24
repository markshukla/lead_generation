"""Structured list extraction from document sections."""

import re

from core.parsing.heading_matcher import (
    is_section_stop_heading,
    line_starts_with_section_heading,
    matches_any_section_heading,
    heading_base_pattern,
)
from core.parsing.regex_patterns import BULLET_PREFIX_RE, HEADING_OPTIONAL_SUFFIXES, LIST_SPLIT_RE, OPTIONAL_ITEM_MARKERS
from core.parsing.utils import clean_text, dedupe_preserving_order, normalize_line_endings


def split_list_text(value: str) -> list[str]:
    return [part.strip() for part in LIST_SPLIT_RE.split(value) if part.strip()]


def clean_list_item(value: str, *, max_len: int) -> str | None:
    cleaned = BULLET_PREFIX_RE.sub("", value).strip()
    if not cleaned:
        return None
    word_limit = 100 if max_len >= 500 else 40
    if len(cleaned.split()) > word_limit and "," in cleaned:
        return None
    return clean_text(cleaned, max_len=max_len)


def extract_inline_heading_items(line: str, headings: list[str], *, max_len: int) -> list[str] | None:
    for heading in headings:
        base = heading_base_pattern(heading)
        match = re.match(
            rf"^\s*{base}{HEADING_OPTIONAL_SUFFIXES}\s*[:\-]\s*(.+)$",
            line,
            flags=re.IGNORECASE,
        )
        if match:
            return [
                cleaned
                for part in split_list_text(match.group(1))
                if (cleaned := clean_text(part, max_len=max_len))
            ]
    return None


def extract_structured_list_section(
    text: str,
    headings: list[str],
    *,
    stop_headings: list[str],
    max_items: int = 20,
    max_len: int = 120,
) -> list[str]:
    lines = normalize_line_endings(text).splitlines()

    items: list[str] = []
    in_section = False
    consecutive_blank_lines = 0
    for raw_line in lines:
        line = raw_line.strip()
        if not line:
            if in_section:
                consecutive_blank_lines += 1
                if consecutive_blank_lines >= 2 and items:
                    break
            continue
        consecutive_blank_lines = 0

        inline = extract_inline_heading_items(line, headings, max_len=max_len)
        if inline is not None:
            items.extend(inline)
            in_section = True
            continue

        if matches_any_section_heading(line, headings):
            in_section = True
            continue

        if in_section and is_section_stop_heading(
            line, active_headings=headings, stop_headings=stop_headings
        ):
            break

        if in_section:
            cleaned = clean_list_item(line, max_len=max_len)
            if cleaned:
                items.append(cleaned)
            elif items:
                break

        if len(items) >= max_items:
            break

    return dedupe_preserving_order(items[:max_items])


def split_mandatory_optional_items(items: list[str]) -> tuple[list[str], list[str]]:
    mandatory: list[str] = []
    optional: list[str] = []
    for item in items:
        if OPTIONAL_ITEM_MARKERS.search(item):
            optional.append(item)
        else:
            mandatory.append(item)
    return mandatory, optional
