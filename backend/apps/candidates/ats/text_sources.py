"""
Resolve resume and JD plain text for ATS scoring.

Priority:
1. Persisted ``resume_raw_text`` / ``jd_raw_text`` on the model
2. On-demand extraction from stored file fields
3. (JD only) synthesize minimal text from structured job fields
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING, Any

from core.parsing.exceptions import UnsupportedDocumentError
from core.parsing.utils import extract_document_text, get_extension
from core.storage_errors import StorageObjectNotFoundError

from apps.candidates.ats import errors as ats_errors

if TYPE_CHECKING:
    from apps.candidates.models import Candidate
    from apps.jobs.models import JobDescription

logger = logging.getLogger(__name__)

DOCX_EXTENSION = ".docx"
RESUME_EXTENSIONS = frozenset({".pdf", DOCX_EXTENSION, ".txt"})
JD_EXTENSIONS = frozenset({".pdf", DOCX_EXTENSION, ".txt"})


def _text_length(value: str | None) -> int:
    return len((value or "").strip())


def _extract_text_from_file_field(
    file_field,
    *,
    supported_extensions: frozenset[str],
    resource_label: str,
) -> tuple[str | None, str | None, dict[str, Any]]:
    """Returns (text, parser_name, details). parser_name is None on failure."""
    details: dict[str, Any] = {
        "file_exists": bool(file_field),
        "file_name": None,
        "parser": None,
    }
    if not file_field:
        return None, None, details

    details["file_name"] = getattr(file_field, "name", None) or str(file_field)
    ext = get_extension(details["file_name"])
    details["file_extension"] = ext

    if ext == ".pdf":
        parser = "pdfplumber/pypdf"
    elif ext == DOCX_EXTENSION:
        parser = "python-docx"
    elif ext == ".txt":
        parser = "text/plain"
    else:
        parser = "unknown"

    details["parser"] = parser
    storage_key = details["file_name"]

    try:
        if storage_key and hasattr(file_field, "storage") and hasattr(file_field.storage, "exists"):
            if not file_field.storage.exists(storage_key):
                details["storage_missing"] = True
                details["storage_key"] = storage_key
                logger.warning(
                    "ats_storage_object_missing resource=%s storage_key=%s",
                    resource_label,
                    storage_key,
                )
                return None, parser, details

        file_field.open("rb")
        try:
            text = extract_document_text(
                file_field,
                supported_extensions=supported_extensions,
                unsupported_message=f"Unsupported {resource_label} format.",
            )
        finally:
            file_field.close()
        stripped = (text or "").strip()
        details["extracted_text_length"] = len(stripped)
        if not stripped:
            return None, parser, details
        return stripped, parser, details
    except UnsupportedDocumentError as exc:
        details["extraction_error"] = str(exc)
        logger.warning(
            "ats_text_extraction_failed resource=%s file=%s error=%s",
            resource_label,
            details["file_name"],
            exc,
        )
        return None, parser, details
    except (FileNotFoundError, StorageObjectNotFoundError) as exc:
        details["storage_missing"] = True
        details["storage_key"] = getattr(exc, "storage_key", None) or storage_key
        details["extraction_error"] = str(exc)
        logger.warning(
            "ats_storage_object_missing resource=%s storage_key=%s error=%s",
            resource_label,
            details["storage_key"],
            exc,
        )
        return None, parser, details
    except Exception as exc:
        details["extraction_error"] = str(exc)
        logger.exception(
            "ats_text_extraction_unexpected resource=%s file=%s",
            resource_label,
            details["file_name"],
        )
        return None, parser, details


def _has_substantive_jd_fields(job: JobDescription) -> bool:
    """True when structured job fields contain enough text for ATS scoring."""
    if job.client_job_designation:
        return True
    mandatory = job.mandatory_skills if isinstance(job.mandatory_skills, list) else []
    if mandatory:
        return True
    optional = job.optional_skills if isinstance(job.optional_skills, list) else []
    if optional:
        return True
    if job.job_location:
        return True
    if job.experience_min is not None or job.experience_max is not None:
        return True
    if job.salary_min is not None or job.salary_max is not None:
        return True
    return False


def synthesize_jd_text_from_fields(job: JobDescription) -> str:
    """Build minimal JD plain text from structured fields when no document exists."""
    parts: list[str] = []
    if job.client_job_designation:
        parts.append(f"Title: {job.client_job_designation}")
    if job.mandatory_skills:
        skills = job.mandatory_skills if isinstance(job.mandatory_skills, list) else []
        if skills:
            parts.append(f"Mandatory skills: {', '.join(str(s) for s in skills)}")
    if job.optional_skills:
        opt = job.optional_skills if isinstance(job.optional_skills, list) else []
        if opt:
            parts.append(f"Optional skills: {', '.join(str(s) for s in opt)}")
    if job.job_location:
        parts.append(f"Location: {job.job_location}")
    if job.experience_min is not None or job.experience_max is not None:
        parts.append(f"Experience: {job.experience_min or '?'}-{job.experience_max or '?'} years")
    if job.salary_min is not None or job.salary_max is not None:
        parts.append(f"Salary: {job.salary_min or '?'} - {job.salary_max or '?'}")
    if job.job_type:
        parts.append(f"Job type: {job.job_type}")
    return "\n".join(parts).strip()


def synthesize_candidate_text_from_fields(candidate: Candidate) -> str:
    """Build structured profile summary text from candidate fields."""
    parts: list[str] = []
    if candidate.full_name:
        parts.append(f"Candidate Name: {candidate.full_name}")
    if candidate.current_title or candidate.current_designation:
        parts.append(f"Title / Designation: {candidate.current_title or candidate.current_designation}")
    if candidate.skills and isinstance(candidate.skills, list):
        parts.append(f"Skills: {', '.join(str(s) for s in candidate.skills)}")
    if candidate.years_of_experience is not None:
        parts.append(f"Experience: {candidate.years_of_experience} years")
    if candidate.current_location or candidate.preferred_location:
        loc = candidate.current_location or candidate.preferred_location
        parts.append(f"Location: {loc}")
    if candidate.expected_ctc or candidate.current_ctc:
        ctc_info = []
        if candidate.current_ctc:
            ctc_info.append(f"Current CTC: {candidate.current_ctc}")
        if candidate.expected_ctc:
            ctc_info.append(f"Expected CTC: {candidate.expected_ctc}")
        parts.append(" | ".join(ctc_info))
    if candidate.notice_period:
        parts.append(f"Notice Period: {candidate.notice_period}")
    return "\n".join(parts).strip()


def resolve_resume_text(candidate: Candidate) -> tuple[str | None, str | None, dict[str, Any]]:
    """
    Resolve resume plain text.

    Combines latest candidate profile fields with resume document text so edits to
    skills, experience, location, CTC, or notice period immediately update ATS scores.
    """
    details: dict[str, Any] = {
        "resume_exists": bool(getattr(candidate, "resume", None)),
        "resume_raw_text_length": _text_length(getattr(candidate, "resume_raw_text", None)),
    }

    raw = (getattr(candidate, "resume_raw_text", None) or "").strip()
    profile_summary = synthesize_candidate_text_from_fields(candidate)

    if raw:
        details["source"] = "resume_raw_text"
        if profile_summary:
            return f"Candidate Profile Overview:\n{profile_summary}\n\nResume Details:\n{raw}", None, details
        return raw, None, details

    if candidate.resume:
        text, _, extract_details = _extract_text_from_file_field(
            candidate.resume,
            supported_extensions=RESUME_EXTENSIONS,
            resource_label="resume",
        )
        details.update(extract_details)
        details["source"] = "resume_file_extraction"

        if text:
            if profile_summary:
                return f"Candidate Profile Overview:\n{profile_summary}\n\nResume Details:\n{text}", None, details
            return text, None, details
        if extract_details.get("storage_missing"):
            return None, ats_errors.RESUME_TEXT_EXTRACTION_FAILED, details
        if extract_details.get("extraction_error"):
            return None, ats_errors.RESUME_TEXT_EXTRACTION_FAILED, details
        return None, ats_errors.RESUME_TEXT_EMPTY, details

    if profile_summary:
        details["source"] = "structured_fields"
        return profile_summary, None, details

    return None, ats_errors.RESUME_NOT_UPLOADED, details


def resolve_jd_text(job: JobDescription) -> tuple[str | None, str | None, dict[str, Any]]:
    """
    Resolve JD plain text.

    Returns (text, error_code, details).
    """
    details: dict[str, Any] = {
        "jd_file_exists": bool(getattr(job, "jd_description", None)),
        "jd_raw_text_length": _text_length(getattr(job, "jd_raw_text", None)),
    }

    raw = (getattr(job, "jd_raw_text", None) or "").strip()
    if raw:
        details["source"] = "jd_raw_text"
        return raw, None, details

    if job.jd_description:
        text, _, extract_details = _extract_text_from_file_field(
            job.jd_description,
            supported_extensions=JD_EXTENSIONS,
            resource_label="job description",
        )
        details.update(extract_details)
        details["source"] = "jd_file_extraction"
        if text:
            return text, None, details
        if extract_details.get("storage_missing"):
            return None, ats_errors.JD_TEXT_EXTRACTION_FAILED, details
        if extract_details.get("extraction_error"):
            return None, ats_errors.JD_TEXT_EXTRACTION_FAILED, details
        return None, ats_errors.JD_TEXT_EMPTY, details

    if _has_substantive_jd_fields(job):
        synthesized = synthesize_jd_text_from_fields(job)
        details["synthesized_text_length"] = len(synthesized)
        if synthesized:
            details["source"] = "structured_fields"
            return synthesized, None, details

    return None, ats_errors.JD_NOT_UPLOADED, details


def persist_resume_raw_text(candidate: Candidate, text: str) -> None:
    """Save extracted resume text without triggering full model save side effects."""
    stripped = (text or "").strip()
    if not stripped:
        return
    if (candidate.resume_raw_text or "").strip() == stripped:
        return
    candidate.resume_raw_text = stripped
    if not candidate.pk:
        return
    candidate.save(update_fields=["resume_raw_text", "updated_at"])


def persist_jd_raw_text(job: JobDescription, text: str) -> None:
    stripped = (text or "").strip()
    if not stripped:
        return
    if (job.jd_raw_text or "").strip() == stripped:
        return
    job.jd_raw_text = stripped
    if not job.pk:
        return
    job.save(update_fields=["jd_raw_text", "updated_at"])


def extract_and_persist_resume_raw_text(candidate: Candidate) -> tuple[str | None, str | None, dict[str, Any]]:
    """Resolve resume text and persist when extracted from file."""
    text, error_code, details = resolve_resume_text(candidate)
    if text and details.get("source") == "resume_file_extraction":
        persist_resume_raw_text(candidate, text)
    return text, error_code, details


def extract_and_persist_jd_raw_text(job: JobDescription) -> tuple[str | None, str | None, dict[str, Any]]:
    text, error_code, details = resolve_jd_text(job)
    if text and details.get("source") in ("jd_file_extraction", "structured_fields"):
        persist_jd_raw_text(job, text)
    return text, error_code, details
