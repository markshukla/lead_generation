"""
Resume Parser
=============
Rule-based resume text extraction and field parsing heuristics only.

No LLM calls, merge logic, or upload orchestration — those live in
``resume_pipeline.py``. Normalization lives in ``resume_service.py``.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from typing import Any

from apps.candidates import candidate_validation
from core.parsing.config_loader import (
    load_experience_section_stop_words,
    load_name_banned_words,
    load_resume_section_headers,
    load_skill_keywords,
    load_title_keywords,
)
from core.parsing.exceptions import UnsupportedDocumentError
from core.parsing.name_normalization import (
    OBJECTIVE_NAME_TOKENS,
    contains_objective_token,
    format_display_name,
    looks_like_person_name_core,
    strip_contact_fragments,
)
from core.parsing.regex_patterns import EMAIL_RE, PHONE_RE, URL_RE
from core.parsing.utils import clean_text, extract_document_text, get_extension, meaningful_lines

logger = logging.getLogger(__name__)

ResumeParseError = UnsupportedDocumentError

_RESUME_SECTION_HEADERS = load_resume_section_headers()
_SECTION_HEADER_HINTS = _RESUME_SECTION_HEADERS["header_hints"]
_EXPERIENCE_HEADING_KEYS = frozenset(
    " ".join(heading.split()) for heading in _RESUME_SECTION_HEADERS["experience_headings"]
)
_EXPERIENCE_SECTION_STOP_WORDS = load_experience_section_stop_words()
_TITLE_SECTION_SKIP_WORDS = frozenset({"summary", "objective", "skills", "experience", "education"})
_SECTION_HEADING_PUNCTUATION_RE = re.compile(r"[&(/\-–—|]")
_SPLIT_NAME_SECTION_LINE_RE = re.compile(
    r"^([A-Za-z][A-Za-z'-]+)\s+(?:PROFESSIONAL\s+)?(?:SUMMARY|PROFILE|OVERVIEW|OBJECTIVE|RESUME|CV)\s*$",
    re.IGNORECASE,
)
_EMBEDDED_SURNAME_LINE_RE = re.compile(
    r"^([A-Z][A-Za-z'-]{2,})\s+(?:IT|LLC|LTD|INC|CORP|PVT|PLC)\b",
)

_DATE_RANGE_LINE_RE = re.compile(
    r"\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\b.*\b(?:present|current)\b"
    r"|\b(?:present|current)\b"
    r"|\b\d{4}\s*[-–—]\s*(?:\d{4}|present|current)\b",
    re.IGNORECASE,
)
_LABELED_PHONE_RE = re.compile(
    r"(?:phone|mobile|tel(?:ephone)?|contact\s*(?:no\.?|number)?)\s*[:\-]\s*([+\d][+\d\s().-]{6,24})",
    re.IGNORECASE,
)
_LIST_PREFIX_RE = re.compile(r"^[\s•●◦▪▫\-*]+")
_COMPANY_PREFIX_BEFORE_DATE_RE = re.compile(
    r"^(.+?)\s+(?="
    r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)"
    r"|\d{4}"
    r")\s*[-–—]",
    re.IGNORECASE,
)
_PRESENT_DATE_RE = re.compile(r"\b(?:present|current)\b", re.IGNORECASE)

EXPLICIT_EXPERIENCE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"\b(?:total|overall|professional|relevant)\s+experience\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\bexperience\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\s+of\s+(?:total\s+|overall\s+|professional\s+|relevant\s+)?experience\b",
        re.IGNORECASE,
    ),
)

@dataclass(frozen=True)
class LabelPatternRule:
    field: str
    pattern: re.Pattern[str]
    max_len: int = 255


@dataclass(frozen=True)
class ResumeParserConfig:
    supported_extensions: frozenset[str]
    name_scan_limit: int
    title_scan_limit: int
    location_scan_limit: int
    max_email_candidates: int
    max_skill_results: int
    max_normalized_skills: int
    name_banned_words: frozenset[str]
    title_keywords: frozenset[str]
    skill_keywords: tuple[str, ...]
    url_field_patterns: tuple[tuple[str, re.Pattern[str]], ...]
    labeled_field_rules: tuple[LabelPatternRule, ...]


DEFAULT_RESUME_PARSER_CONFIG = ResumeParserConfig(
    supported_extensions=frozenset({".pdf", ".docx", ".txt"}),
    name_scan_limit=15,
    title_scan_limit=12,
    location_scan_limit=10,
    max_email_candidates=5,
    max_skill_results=20,
    max_normalized_skills=25,
    name_banned_words=load_name_banned_words(),
    title_keywords=load_title_keywords(),
    skill_keywords=load_skill_keywords(),
    url_field_patterns=(
        ("linkedin_url", re.compile(r"(?:https?://)?(?:www\.)?linkedin\.com/[^\s<>()]+", re.IGNORECASE)),
        ("github_url", re.compile(r"(?:https?://)?(?:www\.)?github\.com/[^\s<>()]+", re.IGNORECASE)),
    ),
    labeled_field_rules=(
        LabelPatternRule(
            field="current_company",
            pattern=re.compile(
                r"(?:current\s+company|company|employer|organization)\s*[:\-]\s*([A-Za-z0-9&.,'() /-]{2,80})",
                re.IGNORECASE,
            ),
        ),
        LabelPatternRule(
            field="current_location",
            pattern=re.compile(
                r"(?:location|current\s+location|address)\s*[:\-]\s*([A-Za-z .,'/-]{2,80})",
                re.IGNORECASE,
            ),
        ),
    ),
)

UNSUPPORTED_EXTENSION_MESSAGE = (
    "Only PDF, DOCX, and TXT resumes can be auto-filled right now."
)
NO_READABLE_TEXT_MESSAGE = (
    "No readable text was found in this resume. You can still fill the form manually."
)
NO_DETAILS_MESSAGE = "No candidate details were detected from this resume."


class ResumeAutofillParser:
    """
    Config-driven resume parser.

    This keeps supported file types, keyword lists, and labeled regex rules
    centralized so parsing heuristics are easier to extend.
    """

    def __init__(self, config: ResumeParserConfig | None = None):
        self.config = config or DEFAULT_RESUME_PARSER_CONFIG

    def extract_resume_text(self, uploaded_file) -> str:
        return extract_document_text(
            uploaded_file,
            supported_extensions=self.config.supported_extensions,
            unsupported_message=UNSUPPORTED_EXTENSION_MESSAGE,
        )

    def parse_candidate_fields_from_text(self, text: str) -> dict[str, Any]:
        lines = meaningful_lines(text)
        parsed: dict[str, Any] = {}

        emails = self._extract_emails(text)
        if emails:
            parsed["primary_email"] = emails[0]
            if len(emails) > 1:
                parsed["secondary_emails"] = emails[1:]

        phone = self._extract_phone(text)
        if phone:
            parsed["phone"] = phone

        full_name = self._extract_full_name(lines)
        if full_name:
            parsed["full_name"] = full_name

        title, company = self._extract_title_and_company(lines, full_name)
        if title:
            parsed["current_title"] = title
            parsed["current_designation"] = title
        if company:
            parsed["current_company"] = company

        location = self._extract_location(text, lines)
        if location:
            parsed["current_location"] = location

        years = self._extract_years_of_experience(text)
        if years is not None:
            parsed["years_of_experience"] = years

        parsed.update(self._extract_urls(text))

        skills = self._extract_skills(text)
        if skills:
            parsed["skills"] = skills

        return parsed

    def _extract_emails(self, text: str) -> list[str]:
        seen: set[str] = set()
        emails: list[str] = []
        for match in EMAIL_RE.findall(text):
            email = match.strip(".,;:()[]{}<>").lower()
            if email in seen:
                continue
            seen.add(email)
            emails.append(email)
        return emails[: self.config.max_email_candidates]

    def _extract_phone(self, text: str) -> str | None:
        labeled_match = _LABELED_PHONE_RE.search(text)
        if labeled_match:
            phone = self._normalize_phone_candidate(labeled_match.group(1))
            if phone:
                return phone

        for match in PHONE_RE.findall(text):
            phone = self._normalize_phone_candidate(match)
            if phone:
                return phone
        return None

    def _normalize_phone_candidate(self, raw: str) -> str | None:
        cleaned = match.strip(" ,;:.") if (match := raw.strip()) else ""
        if not cleaned:
            return None

        candidates = [cleaned]
        digits = re.sub(r"\D", "", cleaned)
        if len(digits) == 10 and digits[0] in "6789":
            candidates.append(f"+91 {digits}")
        elif len(digits) == 12 and digits.startswith("91") and digits[2] in "6789":
            candidates.append(f"+91 {digits[2:]}")

        for candidate in candidates:
            try:
                phone = candidate_validation.validate_phone_optional(candidate)
            except ValueError:
                continue
            if phone:
                return phone
        return None

    def _line_alpha_tokens(self, line: str) -> frozenset[str]:
        return frozenset(token.lower() for token in re.findall(r"[A-Za-z]+", line))

    def _contains_banned_token(self, line: str, banned_words: frozenset[str]) -> bool:
        return bool(self._line_alpha_tokens(line) & banned_words)

    def _normalize_section_line(self, line: str) -> str:
        return " ".join(self._strip_list_prefix(line).lower().split())

    def _is_experience_section_stop(self, line: str) -> bool:
        normalized = self._normalize_section_line(line)
        if not normalized:
            return False
        if normalized in _EXPERIENCE_SECTION_STOP_WORDS:
            return True

        cleaned = re.sub(r"[^\w\s]", " ", normalized)
        words = [word for word in cleaned.split() if word]
        if not words or words[0] not in _EXPERIENCE_SECTION_STOP_WORDS:
            return False
        if len(words) == 1:
            return True
        if _SECTION_HEADING_PUNCTUATION_RE.search(normalized):
            return True

        stripped = self._strip_list_prefix(line)
        return stripped.isupper() and len(words) <= 5

    def _prepare_name_candidate_line(self, line: str) -> str:
        """
        Strip contact fragments (email/phone/URL) before name heuristics.

        Keeps honorifics and suffixes on the remaining text so military /
        professional CV headers remain intact in the display value.
        """
        return strip_contact_fragments(line)

    def _name_candidates_from_line(self, line: str) -> list[str]:
        prepared = self._prepare_name_candidate_line(line)
        if not prepared:
            return []

        pipe_segments = [segment.strip() for segment in prepared.split("|") if segment.strip()]
        if len(pipe_segments) >= 3:
            return []

        segments = [prepared]
        if "|" in prepared:
            segments.extend(pipe_segments)

        candidates: list[str] = []
        seen: set[str] = set()
        for segment in segments:
            candidate = format_display_name(segment)
            key = candidate.lower()
            if not candidate or key in seen:
                continue
            seen.add(key)
            candidates.append(candidate)
        return candidates

    def _looks_like_name_token(self, token: str) -> bool:
        if len(token) < 2 or not re.fullmatch(r"[A-Za-z][A-Za-z'-]*", token):
            return False
        key = token.lower()
        if key in self.config.title_keywords or key in OBJECTIVE_NAME_TOKENS:
            return False
        if key in self.config.name_banned_words:
            return False
        return True

    def _extract_split_header_name(self, lines: list[str]) -> str | None:
        """
        Reconstruct a name when PDF layout splits it across lines, e.g.
        ``DHANANJAYAN PROFESSIONAL SUMMARY`` followed by ``MANIRAJ IT ...``.
        """
        first_name: str | None = None
        surname: str | None = None

        for line in lines[: self.config.name_scan_limit]:
            prepared = self._prepare_name_candidate_line(line).strip()
            if not prepared:
                continue

            section_match = _SPLIT_NAME_SECTION_LINE_RE.match(prepared)
            if section_match:
                token = section_match.group(1)
                if token.isupper() and self._looks_like_name_token(token):
                    first_name = format_display_name(token)
                continue

            surname_match = _EMBEDDED_SURNAME_LINE_RE.match(prepared)
            if surname_match:
                token = surname_match.group(1)
                if token.isupper() and self._looks_like_name_token(token):
                    surname = format_display_name(token)

        if not first_name or not surname:
            return None

        combined = format_display_name(f"{first_name} {surname}")
        if self._looks_like_person_name(combined):
            return combined
        return None

    def _extract_full_name(self, lines: list[str]) -> str | None:
        split_name = self._extract_split_header_name(lines)
        if split_name:
            return split_name

        for line in lines[: self.config.name_scan_limit]:
            for candidate in self._name_candidates_from_line(line):
                if self._contains_banned_token(candidate, self.config.name_banned_words):
                    continue
                if any(ch.isdigit() for ch in candidate):
                    continue
                if len(candidate) < 4:
                    continue
                if self._looks_like_job_title(candidate):
                    continue
                if self._looks_like_section_header(candidate):
                    continue
                if not self._looks_like_person_name(candidate):
                    continue
                return candidate
        return None

    def _looks_like_section_header(self, value: str) -> bool:
        """
        ``True`` when ``value`` is clearly a resume section heading rather than
        a person's name. We only reject 2-token ALL-CAPS lines where either
        token is a known banned/header word, which is precise enough to avoid
        false positives on real names.
        """
        if not value or not value.isupper():
            return False
        tokens = [token.lower() for token in value.split() if token]
        if len(tokens) != 2:
            return False
        banned = self.config.name_banned_words
        return any(token in _SECTION_HEADER_HINTS or token in banned for token in tokens)

    def _looks_like_objective_line(self, line: str) -> bool:
        return contains_objective_token(line)

    def _extract_title_and_company(self, lines: list[str], full_name: str | None) -> tuple[str | None, str | None]:
        title: str | None = None
        company: str | None = None

        for line in lines[: self.config.title_scan_limit]:
            lowered = line.lower()
            if full_name and line == full_name:
                continue
            if EMAIL_RE.search(line) or URL_RE.search(line):
                continue
            if self._contains_banned_token(line, _TITLE_SECTION_SKIP_WORDS):
                continue
            if self._looks_like_objective_line(line):
                continue
            if len(line) > 80:
                continue
            if self._looks_like_person_name(line):
                continue
            if " at " in lowered:
                parts = re.split(r"\bat\b", line, maxsplit=1, flags=re.IGNORECASE)
                if len(parts) == 2:
                    return (
                        clean_text(parts[0], max_len=255),
                        clean_text(parts[1], max_len=255),
                    )
            if 2 <= len(line.split()) <= 8 and not any(ch.isdigit() for ch in line):
                title = clean_text(line, max_len=255)
                break

        if not company:
            company = self._extract_company_from_present_job(lines)
        if not company:
            company = self._extract_company_from_experience(lines)
        if not company:
            company = self._extract_labeled_field("current_company", "\n".join(lines[:40]))
        return title, company

    def _strip_list_prefix(self, line: str) -> str:
        return _LIST_PREFIX_RE.sub("", line.strip()).strip()

    def _is_experience_section_heading(self, line: str) -> bool:
        normalized = self._strip_list_prefix(line)
        key = " ".join(normalized.lower().split())
        return key in _EXPERIENCE_HEADING_KEYS

    def _company_from_lines_before(self, lines: list[str], index: int, *, lookback: int = 5) -> str | None:
        """Walk backwards from a date line to find the nearest employer name."""
        for j in range(index - 1, max(index - lookback - 1, -1), -1):
            candidate = self._strip_list_prefix(lines[j].strip())
            if not candidate:
                continue
            if _DATE_RANGE_LINE_RE.search(candidate):
                continue
            if self._looks_like_company_name(candidate):
                return clean_text(candidate, max_len=255)
        return None

    def _extract_company_prefix_from_date_line(self, line: str) -> str | None:
        match = _COMPANY_PREFIX_BEFORE_DATE_RE.match(line.strip())
        if not match:
            return None
        return clean_text(match.group(1), max_len=255)

    def _extract_company_from_present_job(self, lines: list[str]) -> str | None:
        """
        Find the employer for the most recent role (date line containing Present/Current).

        PDF extraction often inserts a job-title line between company and dates::

            APPLE
            DATA ARCHITECT | DATA LEAD
            Jan 2020 - Present
        """
        for index, line in enumerate(lines):
            stripped = self._strip_list_prefix(line)
            if not stripped or not _PRESENT_DATE_RE.search(stripped):
                continue
            if not _DATE_RANGE_LINE_RE.search(stripped):
                continue

            prefix = self._extract_company_prefix_from_date_line(stripped)
            if prefix and self._looks_like_company_name(prefix):
                return prefix

            company = self._company_from_lines_before(lines, index)
            if company:
                return company
        return None

    def _extract_company_from_experience(self, lines: list[str]) -> str | None:
        """
        Parse the first employer from a WORK EXPERIENCE block.

        Handles layouts like::

            WORK EXPERIENCE
            APPLE
            Jan 2020 - Present
            Data Architect | Data Lead
        """
        in_section = False

        for index, line in enumerate(lines):
            stripped = line.strip()
            if not stripped:
                continue

            if self._is_experience_section_heading(stripped):
                in_section = True
                continue

            if not in_section:
                continue

            if self._is_experience_section_stop(stripped):
                break

            if _DATE_RANGE_LINE_RE.search(stripped):
                if _PRESENT_DATE_RE.search(stripped):
                    company = self._company_from_lines_before(lines, index)
                    if company:
                        return company
                    prefix = self._extract_company_prefix_from_date_line(stripped)
                    if prefix and self._looks_like_company_name(prefix):
                        return prefix
                continue

            if self._looks_like_company_name(stripped):
                continue

        return None

    def _looks_like_company_name(self, value: str) -> bool:
        cleaned = value.strip()
        if not cleaned or len(cleaned) > 80:
            return False
        if EMAIL_RE.search(cleaned) or URL_RE.search(cleaned):
            return False
        if _DATE_RANGE_LINE_RE.search(cleaned):
            return False
        if "|" in cleaned:
            return False
        tokens = {token.lower() for token in re.findall(r"[A-Za-z]+", cleaned)}
        if tokens & self.config.name_banned_words:
            return False
        if self._looks_like_person_name(cleaned):
            return False
        if self._looks_like_job_title(cleaned) and not cleaned.isupper():
            return False

        tokens = [token for token in re.split(r"\s+", cleaned) if token]
        if not 1 <= len(tokens) <= 5:
            return False
        if any(ch.isdigit() for ch in cleaned):
            return False
        return bool(re.fullmatch(r"[A-Za-z0-9&.,'() /-]+", cleaned))

    def _looks_like_job_title(self, value: str) -> bool:
        tokens = [token.lower() for token in re.split(r"\s+", value) if token]
        return any(token in self.config.title_keywords for token in tokens)

    def _looks_like_person_name(self, value: str) -> bool:
        return looks_like_person_name_core(
            value,
            title_keywords=self.config.title_keywords,
        )

    def _extract_location(self, text: str, lines: list[str]) -> str | None:
        labeled_location = self._extract_labeled_field("current_location", text)
        if labeled_location:
            return labeled_location

        for line in lines[: self.config.location_scan_limit]:
            if any(ch.isdigit() for ch in line):
                continue
            if EMAIL_RE.search(line) or URL_RE.search(line):
                continue
            if "," in line and 2 <= len(line.split()) <= 6:
                return clean_text(line, max_len=255)
        return None

    def _extract_years_of_experience(self, text: str) -> float | None:
        years: list[float] = []
        for pattern in EXPLICIT_EXPERIENCE_PATTERNS:
            for match in pattern.findall(text):
                try:
                    value = float(match)
                except ValueError:
                    continue
                if 0 <= value <= candidate_validation.YEARS_EXP_MAX:
                    years.append(value)
        return max(years) if years else None

    def _extract_urls(self, text: str) -> dict[str, str]:
        parsed: dict[str, str] = {}

        for field_name, pattern in self.config.url_field_patterns:
            match = pattern.search(text)
            if match:
                parsed[field_name] = match.group(0).strip(".,;:()[]{}<>")

        for match in URL_RE.findall(text):
            url = match.strip(".,;:()[]{}<>")
            lowered = url.lower()
            if any(domain in lowered for domain in ("linkedin.com", "github.com")):
                continue
            if "portfolio_url" not in parsed:
                parsed["portfolio_url"] = url
        return parsed

    def _extract_skills(self, text: str) -> list[str]:
        lowered = text.lower()
        found: list[str] = []
        for skill in self.config.skill_keywords:
            pattern = re.escape(skill.lower()).replace(r"\ ", r"\s+")
            if re.search(rf"(?<!\w){pattern}(?!\w)", lowered):
                found.append(skill)
        return found[: self.config.max_skill_results]

    def _extract_labeled_field(self, field_name: str, text: str) -> str | None:
        for rule in self.config.labeled_field_rules:
            if rule.field != field_name:
                continue
            match = rule.pattern.search(text)
            if match:
                return clean_text(match.group(1), max_len=rule.max_len)
        return None


_DEFAULT_PARSER = ResumeAutofillParser()


def extract_resume_text(uploaded_file) -> str:
    return _DEFAULT_PARSER.extract_resume_text(uploaded_file)


def parse_candidate_fields_from_text(text: str) -> dict[str, Any]:
    return _DEFAULT_PARSER.parse_candidate_fields_from_text(text)


def get_supported_extensions() -> frozenset[str]:
    """Expose supported upload extensions for serializer validation."""
    return _DEFAULT_PARSER.config.supported_extensions


def validate_supported_extension(filename: str) -> None:
    """
    Raise :class:`ResumeParseError` if ``filename`` has an unsupported extension.
    Used by the ViewSet serializer so API-level validation stays in sync with
    the parser config (single source of truth).
    """
    extension = get_extension(filename)
    if extension not in get_supported_extensions():
        raise ResumeParseError(UNSUPPORTED_EXTENSION_MESSAGE)
