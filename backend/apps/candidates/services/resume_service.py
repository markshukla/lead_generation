"""
Resume Service
==============
Parse uploaded resumes into candidate-shaped autofill data.

This module is intentionally separate from `candidate_service.py` so resume
text extraction and parsing heuristics can evolve without bloating candidate
CRUD logic.
"""

from __future__ import annotations

import logging
import os
import re
from dataclasses import dataclass
from typing import Any, Callable

from docx import Document
from pypdf import PdfReader

from apps.candidates import candidate_validation

logger = logging.getLogger(__name__)

EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+", re.IGNORECASE)
URL_RE = re.compile(r"(?:https?://|www\.)[^\s<>()]+", re.IGNORECASE)
PHONE_RE = re.compile(r"(?:\+\d{1,3}[\s\-]?)?(?:\(?\d{2,5}\)?[\s\-]?){2,5}\d{2,5}")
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

# Generic words that often pair with banned section-header words to form
# ALL-CAPS headings (e.g. "PROFESSIONAL SNAPSHOT", "WORK EXPERIENCE",
# "CONTACT INFORMATION"). Any 2-token ALL-CAPS line where either token is in
# this set OR in ``name_banned_words`` is treated as a section header, not a
# person's name.
_SECTION_HEADER_HINTS: frozenset[str] = frozenset({
    "professional",
    "personal",
    "work",
    "career",
    "technical",
    "educational",
    "academic",
    "contact",
    "additional",
    "other",
    "core",
    "key",
})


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
    name_scan_limit=8,
    title_scan_limit=12,
    location_scan_limit=10,
    max_email_candidates=5,
    max_skill_results=20,
    max_normalized_skills=25,
    name_banned_words=frozenset({
        "resume",
        "curriculum",
        "vitae",
        "email",
        "phone",
        "mobile",
        "contact",
        "summary",
        "objective",
        "linkedin",
        "github",
        "portfolio",
        "experience",
        "education",
        "skills",
        "projects",
        "profile",
        # Section headers that look like 2-word names but aren't:
        "snapshot",
        "qualifications",
        "qualification",
        "achievements",
        "accomplishments",
        "certifications",
        "declaration",
        "references",
        "hobbies",
        "interests",
        "languages",
        "strengths",
        "expertise",
        "responsibilities",
        "technologies",
        "tools",
        "awards",
        "publications",
    }),
    title_keywords=frozenset({
        "analyst",
        "engineer",
        "developer",
        "manager",
        "consultant",
        "scientist",
        "specialist",
        "architect",
        "lead",
        "intern",
        "designer",
        "administrator",
        "recruiter",
        "coordinator",
        "executive",
        "associate",
        "director",
        "officer",
        "tester",
        "qa",
        "devops",
        "backend",
        "frontend",
        "fullstack",
        "data",
        "software",
        "product",
        "marketing",
        "sales",
        "support",
        "operations",
    }),
    skill_keywords=(
        "Python",
        "Django",
        "Flask",
        "FastAPI",
        "JavaScript",
        "TypeScript",
        "React",
        "Next.js",
        "Node.js",
        "PostgreSQL",
        "MySQL",
        "MongoDB",
        "Redis",
        "Docker",
        "Kubernetes",
        "AWS",
        "Azure",
        "GCP",
        "HTML",
        "CSS",
        "Tailwind",
        "Bootstrap",
        "Java",
        "Spring Boot",
        "C#",
        ".NET",
        "PHP",
        "Laravel",
        "Ruby on Rails",
        "Git",
        "REST API",
        "GraphQL",
    ),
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

TEXT_EXTRACTORS: dict[str, Callable[[Any], str]] = {}
FIELD_NORMALIZERS: dict[str, Callable[[Any], Any]] = {}

UNSUPPORTED_EXTENSION_MESSAGE = (
    "Only PDF, DOCX, and TXT resumes can be auto-filled right now."
)
NO_READABLE_TEXT_MESSAGE = (
    "No readable text was found in this resume. You can still fill the form manually."
)
NO_DETAILS_MESSAGE = "No candidate details were detected from this resume."
AI_FALLBACK_USED_MESSAGE = "AI assistance was used to complete missing fields."
AI_FALLBACK_UNAVAILABLE_MESSAGE = (
    "AI assistance was attempted but returned no result "
    "(check GEMINI_API_KEY / RESUME_LLM_MODEL and restart the server)."
)


class ResumeParseError(ValueError):
    """Raised when an uploaded resume cannot be parsed safely."""


def register_text_extractor(extension: str) -> Callable[[Callable[[Any], str]], Callable[[Any], str]]:
    def decorator(func: Callable[[Any], str]) -> Callable[[Any], str]:
        TEXT_EXTRACTORS[extension.lower()] = func
        return func

    return decorator


def register_field_normalizer(field_name: str) -> Callable[[Callable[[Any], Any]], Callable[[Any], Any]]:
    def decorator(func: Callable[[Any], Any]) -> Callable[[Any], Any]:
        FIELD_NORMALIZERS[field_name] = func
        return func

    return decorator


class ResumeAutofillParser:
    """
    Config-driven resume parser.

    This keeps supported file types, keyword lists, labeled regex rules, and
    normalization behavior centralized so the service is easier to extend.
    """

    def __init__(self, config: ResumeParserConfig | None = None):
        self.config = config or DEFAULT_RESUME_PARSER_CONFIG

    def parse_rules_only_from_upload(self, uploaded_file) -> dict[str, Any]:
        """Rule-based autofill from an upload only (no LLM/merge). For the full pipeline use ``parse_resume_upload`` at module scope."""
        extension = _get_extension(uploaded_file.name)
        if extension not in self.config.supported_extensions:
            raise ResumeParseError(UNSUPPORTED_EXTENSION_MESSAGE)

        text = self.extract_resume_text(uploaded_file)
        warnings: list[str] = []
        if not text.strip():
            return {
                "fields": {},
                "warnings": [NO_READABLE_TEXT_MESSAGE],
            }

        parsed = self.parse_candidate_fields_from_text(text)
        normalized = self.normalize_autofill_payload(parsed)
        if not normalized:
            warnings.append(NO_DETAILS_MESSAGE)

        return {"fields": normalized, "warnings": warnings}

    def extract_resume_text(self, uploaded_file) -> str:
        extension = _get_extension(uploaded_file.name)
        extractor = TEXT_EXTRACTORS.get(extension)
        if extractor is None:
            raise ResumeParseError("Unsupported resume format for autofill.")

        try:
            uploaded_file.seek(0)
            return extractor(uploaded_file)
        except ResumeParseError:
            raise
        except Exception as exc:
            raise ResumeParseError("We could not read this resume file for autofill.") from exc
        finally:
            try:
                uploaded_file.seek(0)
            except Exception:
                pass

    def parse_candidate_fields_from_text(self, text: str) -> dict[str, Any]:
        lines = _meaningful_lines(text)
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

    def normalize_autofill_payload(self, parsed_data: dict[str, Any]) -> dict[str, Any]:
        normalized: dict[str, Any] = {}
        for field_name, normalizer in FIELD_NORMALIZERS.items():
            if field_name == "secondary_emails":
                continue
            value = normalizer(parsed_data.get(field_name))
            if value in (None, "", []):
                continue
            normalized[field_name] = value

        secondary_emails = _normalize_secondary_emails(
            parsed_data.get("secondary_emails"),
            normalized.get("primary_email", ""),
        )
        if secondary_emails:
            normalized["secondary_emails"] = secondary_emails

        return normalized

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
        for match in PHONE_RE.findall(text):
            cleaned = match.strip(" ,;:.")
            try:
                phone = candidate_validation.validate_phone_optional(cleaned)
            except ValueError:
                continue
            if phone:
                return phone
        return None

    def _extract_full_name(self, lines: list[str]) -> str | None:
        for line in lines[: self.config.name_scan_limit]:
            lowered = line.lower()
            if any(word in lowered for word in self.config.name_banned_words):
                continue
            if EMAIL_RE.search(line) or URL_RE.search(line):
                continue
            if any(ch.isdigit() for ch in line):
                continue
            tokens = [token for token in re.split(r"\s+", line) if token]
            if not 2 <= len(tokens) <= 4:
                continue
            candidate = re.sub(r"[^A-Za-z .'-]", "", line).strip()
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

    def _extract_title_and_company(self, lines: list[str], full_name: str | None) -> tuple[str | None, str | None]:
        for line in lines[: self.config.title_scan_limit]:
            lowered = line.lower()
            if full_name and line == full_name:
                continue
            if EMAIL_RE.search(line) or URL_RE.search(line):
                continue
            if any(word in lowered for word in ("summary", "objective", "skills", "experience", "education")):
                continue
            if len(line) > 80:
                continue
            if self._looks_like_person_name(line):
                continue
            if " at " in lowered:
                parts = re.split(r"\bat\b", line, maxsplit=1, flags=re.IGNORECASE)
                if len(parts) == 2:
                    return (
                        _clean_optional_string(parts[0], max_len=255),
                        _clean_optional_string(parts[1], max_len=255),
                    )
            if 2 <= len(line.split()) <= 8 and not any(ch.isdigit() for ch in line):
                return _clean_optional_string(line, max_len=255), None

        return None, self._extract_labeled_field("current_company", "\n".join(lines[:20]))

    def _looks_like_job_title(self, value: str) -> bool:
        tokens = [token.lower() for token in re.split(r"\s+", value) if token]
        return any(token in self.config.title_keywords for token in tokens)

    def _looks_like_person_name(self, value: str) -> bool:
        cleaned = re.sub(r"[^A-Za-z .'-]", " ", value).strip()
        tokens = [token for token in cleaned.split() if token]
        if not 2 <= len(tokens) <= 4:
            return False
        if any(token.lower() in self.config.title_keywords for token in tokens):
            return False
        if any(len(token) == 1 for token in tokens):
            return False
        return all(re.fullmatch(r"[A-Za-z][A-Za-z'-]*", token) for token in tokens)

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
                return _clean_optional_string(line, max_len=255)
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
                return _clean_optional_string(match.group(1), max_len=rule.max_len)
        return None


@register_text_extractor(".pdf")
def _extract_pdf_text(uploaded_file) -> str:
    # Prefer pdfplumber for layout-aware extraction; fall back to pypdf if it
    # fails or returns empty text (e.g. malformed PDFs or pdfplumber missing).
    try:
        import pdfplumber  # noqa: WPS433 — lazy optional dependency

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


@register_text_extractor(".docx")
def _extract_docx_text(uploaded_file) -> str:
    document = Document(uploaded_file)
    return "\n".join(p.text for p in document.paragraphs)


@register_text_extractor(".txt")
def _extract_txt_text(uploaded_file) -> str:
    raw = uploaded_file.read()
    if isinstance(raw, bytes):
        # Try UTF-8 first, then a permissive fallback so exotic encodings
        # (e.g. Latin-1 dumps from legacy ATS systems) still parse.
        for encoding in ("utf-8", "utf-8-sig", "latin-1"):
            try:
                return raw.decode(encoding)
            except UnicodeDecodeError:
                continue
        return raw.decode("utf-8", errors="ignore")
    return str(raw)


def _get_extension(filename: str | None) -> str:
    return os.path.splitext((filename or "").lower())[1]


def _meaningful_lines(text: str) -> list[str]:
    lines: list[str] = []
    for raw in text.splitlines():
        line = " ".join(raw.strip().split())
        if line:
            lines.append(line)
    return lines


@register_field_normalizer("full_name")
def _normalize_full_name(value: Any) -> str | None:
    full_name = _clean_optional_string(value, max_len=200)
    if not full_name:
        return None
    try:
        return candidate_validation.validate_full_name(full_name)
    except ValueError:
        return None


@register_field_normalizer("primary_email")
def _normalize_primary_email(value: Any) -> str | None:
    if not value:
        return None
    try:
        return candidate_validation.validate_primary_email_format(value)
    except ValueError:
        return None


@register_field_normalizer("secondary_emails")
def _normalize_secondary_emails(value: Any, primary_email: str = "") -> list[str]:
    if not value:
        return []
    seen: set[str] = set()
    out: list[str] = []
    for raw in value:
        try:
            email = candidate_validation.validate_primary_email_format(raw)
        except ValueError:
            continue
        if email == primary_email or email in seen:
            continue
        seen.add(email)
        out.append(email)
    return out


@register_field_normalizer("phone")
def _normalize_phone(value: Any) -> str | None:
    if not value:
        return None
    try:
        return candidate_validation.validate_phone_optional(value)
    except ValueError:
        return None


@register_field_normalizer("linkedin_url")
@register_field_normalizer("github_url")
@register_field_normalizer("portfolio_url")
def _normalize_optional_url(value: Any) -> str | None:
    if not value:
        return None
    try:
        return candidate_validation.normalize_optional_http_url(value)
    except ValueError:
        return None


@register_field_normalizer("years_of_experience")
def _normalize_years_of_experience(value: Any) -> float | None:
    if value in (None, ""):
        return None
    try:
        normalized_years = candidate_validation.validate_years_of_experience_optional(value)
    except ValueError:
        return None
    return float(normalized_years) if normalized_years is not None else None


def _normalize_short_text(value: Any, *, max_len: int) -> str | None:
    return _clean_optional_string(value, max_len=max_len)


@register_field_normalizer("current_title")
def _normalize_current_title(value: Any) -> str | None:
    return _normalize_short_text(value, max_len=255)


@register_field_normalizer("current_designation")
def _normalize_current_designation(value: Any) -> str | None:
    return _normalize_short_text(value, max_len=255)


@register_field_normalizer("current_company")
def _normalize_current_company(value: Any) -> str | None:
    return _normalize_short_text(value, max_len=255)


@register_field_normalizer("current_location")
def _normalize_current_location(value: Any) -> str | None:
    return _normalize_short_text(value, max_len=255)


@register_field_normalizer("industry")
def _normalize_industry(value: Any) -> str | None:
    return _normalize_short_text(value, max_len=255)


def _normalize_string_list(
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
        item = _clean_optional_string(raw, max_len=max_len)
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


@register_field_normalizer("skills")
def _normalize_skills(value: Any) -> list[str]:
    if not value:
        return []
    cleaned: list[str] = []
    seen: set[str] = set()
    for raw in value:
        skill = " ".join(str(raw).strip().split())
        if not skill:
            continue
        key = skill.lower()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append(skill[:100])
    return cleaned[: DEFAULT_RESUME_PARSER_CONFIG.max_normalized_skills]


@register_field_normalizer("education_highlights")
def _normalize_education_highlights(value: Any) -> list[str]:
    return _normalize_string_list(value, max_items=15, max_len=255)


@register_field_normalizer("key_achievements")
def _normalize_key_achievements(value: Any) -> list[str]:
    return _normalize_string_list(value, max_items=15, max_len=255)


def _clean_optional_string(value: Any, *, max_len: int) -> str | None:
    if value is None:
        return None
    cleaned = " ".join(str(value).strip().split())
    if not cleaned:
        return None
    return cleaned[:max_len]


_DEFAULT_PARSER = ResumeAutofillParser()


def parse_resume_upload(uploaded_file) -> dict[str, Any]:
    """
    Public entry point for resume autofill.

    Delegates to the resume_pipeline (Extract -> Rule Parser -> optional Gemini AI
    fallback -> Merge -> Normalize -> Confidence) so callers get the combined
    best-effort result. Import is local to avoid a circular import at
    module load time.
    """
    from apps.candidates.services import resume_pipeline  # local import to avoid cycle

    return resume_pipeline.run_resume_pipeline(uploaded_file)


def parse_resumes_bulk(files: list) -> list[dict[str, Any]]:
    """
    Run :func:`parse_resume_upload` for each file sequentially.

    One failing file does not abort the batch. Each list item is either
    a success object (``fields`` / ``warnings`` / ``confidence`` / ``source``)
    or a failure with ``ok``/``error`` as documented for the bulk-parse API.
    """
    results: list[dict[str, Any]] = []
    for index, uploaded_file in enumerate(files):
        name = (getattr(uploaded_file, "name", None) or "") or f"file_{index}"
        try:
            payload = parse_resume_upload(uploaded_file)
            results.append(
                {
                    "index": index,
                    "file_name": name,
                    "ok": True,
                    "fields": payload["fields"],
                    "warnings": payload["warnings"],
                    "confidence": payload["confidence"],
                    "source": payload["source"],
                }
            )
        except ResumeParseError as exc:
            results.append(
                {
                    "index": index,
                    "file_name": name,
                    "ok": False,
                    "error": {"code": "PARSE_ERROR", "message": str(exc)},
                }
            )
        except Exception as exc:  # noqa: BLE001 — surface safe message per file
            logger.exception("Unexpected error parsing resume in bulk: %s", name)
            results.append(
                {
                    "index": index,
                    "file_name": name,
                    "ok": False,
                    "error": {
                        "code": "PARSE_ERROR",
                        "message": "Failed to parse this resume. Try another file or add details manually.",
                    },
                }
            )
    return results


def extract_resume_text(uploaded_file) -> str:
    return _DEFAULT_PARSER.extract_resume_text(uploaded_file)


def parse_candidate_fields_from_text(text: str) -> dict[str, Any]:
    return _DEFAULT_PARSER.parse_candidate_fields_from_text(text)


def normalize_autofill_payload(parsed_data: dict[str, Any]) -> dict[str, Any]:
    return _DEFAULT_PARSER.normalize_autofill_payload(parsed_data)


def get_supported_extensions() -> frozenset[str]:
    """Expose supported upload extensions for serializer validation."""
    return _DEFAULT_PARSER.config.supported_extensions


def validate_supported_extension(filename: str) -> None:
    """
    Raise :class:`ResumeParseError` if ``filename`` has an unsupported extension.
    Used by the ViewSet serializer so API-level validation stays in sync with
    the parser config (single source of truth).
    """
    extension = _get_extension(filename)
    if extension not in get_supported_extensions():
        raise ResumeParseError(UNSUPPORTED_EXTENSION_MESSAGE)


def validate_resume_upload_security(uploaded_file) -> None:
    """
    Serializer hook for resume upload preflight.

    Legacy parser validates extension via :func:`validate_supported_extension`;
    keep this as a stable no-op so API serializers do not require a separate
    security module.
    """
    name = getattr(uploaded_file, "name", "") or ""
    if name:
        validate_supported_extension(name)
