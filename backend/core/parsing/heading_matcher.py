"""Prefix-tolerant section heading detection."""

import re

from core.parsing.regex_patterns import HEADING_OPTIONAL_SUFFIXES


def heading_base_pattern(heading: str) -> str:
    return re.escape(heading).replace("\\ ", r"\s+")


def matches_section_heading(line: str, heading: str) -> bool:
    base = heading_base_pattern(heading)
    pattern = rf"^\s*{base}{HEADING_OPTIONAL_SUFFIXES}\s*:?\s*$"
    return bool(re.match(pattern, line, re.IGNORECASE))


def line_starts_with_section_heading(line: str, heading: str) -> bool:
    """Block heading or inline ``Heading: rest of line`` — used for section boundaries."""
    base = heading_base_pattern(heading)
    pattern = rf"^\s*{base}{HEADING_OPTIONAL_SUFFIXES}\s*(?:[:\-].*)?$"
    return bool(re.match(pattern, line, re.IGNORECASE))


def matches_any_section_heading(line: str, headings: list[str]) -> bool:
    return any(matches_section_heading(line, heading) for heading in headings)


def is_section_stop_heading(line: str, *, active_headings: list[str], stop_headings: list[str]) -> bool:
    for heading in stop_headings:
        if heading in active_headings and matches_section_heading(line, heading):
            return False
        if line_starts_with_section_heading(line, heading):
            return True
    return False
