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

MIN_USABLE_DOCUMENT_TEXT_CHARS = 80
AI_RECOVERY_MARKER = "[AI-derived resume recovery — not original document text]"


def _text_length(value: str | None) -> int:
    return len((value or "").strip())


def is_document_text_usable(text: str | None) -> bool:
    stripped = (text or "").strip()
    if len(stripped) < MIN_USABLE_DOCUMENT_TEXT_CHARS:
        return False
    return any(ch.isalnum() for ch in stripped)


def has_persistable_document_text(text: str | None) -> bool:
    """True when deterministic extraction produced any storable plain text."""
    stripped = (text or "").strip()
    return bool(stripped) and any(ch.isalnum() for ch in stripped)


def _normalize_for_grounding(value: str) -> str:
    return " ".join(value.lower().split())


def _value_supported_by_resume_text(value: str, resume_raw_text: str) -> bool:
    needle = _normalize_for_grounding(value)
    if len(needle) < 2:
        return False
    haystack = _normalize_for_grounding(resume_raw_text)
    if needle in haystack:
        return True
    tokens = [token for token in needle.split() if len(token) >= 2]
    if len(tokens) >= 2:
        return all(token in haystack for token in tokens)
    return False


def ground_fields_in_resume_text(fields: dict[str, Any], resume_raw_text: str) -> dict[str, Any]:
    """Drop LLM/rule fields that do not appear in the persisted document text."""
    if not fields or not resume_raw_text.strip():
        return {}
    grounded: dict[str, Any] = {}
    for key, value in fields.items():
        if value in (None, "", []):
            continue
        if isinstance(value, list):
            kept = [
                item
                for item in value
                if str(item).strip() and _value_supported_by_resume_text(str(item), resume_raw_text)
            ]
            if kept:
                grounded[key] = kept
            continue
        if isinstance(value, (int, float)):
            if str(value) in resume_raw_text:
                grounded[key] = value
            continue
        text = str(value).strip()
        if text and _value_supported_by_resume_text(text, resume_raw_text):
            grounded[key] = value
    return grounded


def rules_extraction_is_sufficient(resume_raw_text: str) -> tuple[bool, str]:
    from apps.candidates.services.resume_parser import parse_candidate_fields_from_text
    from apps.candidates.services.resume_pipeline import evaluate_parse_strength

    fields = parse_candidate_fields_from_text(resume_raw_text)
    is_weak, reason = evaluate_parse_strength(fields)
    return (not is_weak), reason


def get_resume_text_for_parsing(candidate: "Candidate") -> str:
    """Document text first; AI recovery only when deterministic document text is absent."""
    document = (getattr(candidate, "resume_raw_text", None) or "").strip()
    if document:
        return document
    return (getattr(candidate, "resume_ai_recovery_text", None) or "").strip()


def _extract_document_text_from_file_field(
    file_field,
    *,
    resource_label: str = "resume",
) -> tuple[str | None, dict[str, Any]]:
    text, _parser, details = _extract_text_from_file_field(
        file_field,
        supported_extensions=RESUME_EXTENSIONS,
        resource_label=resource_label,
    )
    stripped = (text or "").strip()
    return stripped or None, details


def _format_ai_recovery_narrative(fields: dict[str, Any]) -> str:
    lines: list[str] = [AI_RECOVERY_MARKER, ""]
    scalar_labels = (
        ("full_name", "Name"),
        ("current_title", "Title"),
        ("current_designation", "Designation"),
        ("current_company", "Company"),
        ("current_location", "Location"),
        ("years_of_experience", "Experience (years)"),
        ("industry", "Industry"),
    )
    for key, label in scalar_labels:
        value = fields.get(key)
        if value is not None and str(value).strip():
            lines.append(f"{label}: {value}")
    for key, label in (("skills", "Skills"), ("education_highlights", "Education"), ("key_achievements", "Achievements")):
        value = fields.get(key)
        if isinstance(value, list) and value:
            lines.append(f"{label}: {', '.join(str(v) for v in value if str(v).strip())}")
        elif isinstance(value, str) and value.strip():
            lines.append(f"{label}: {value.strip()}")
    body = "\n".join(lines).strip()
    return body if len(body) > len(AI_RECOVERY_MARKER) + 5 else ""


def _attempt_grounded_ai_recovery_from_resume_raw_text(resume_raw_text: str) -> tuple[str | None, dict[str, Any]]:
    """
    AI fallback: reads only ``resume_raw_text`` (same deterministic document text).
    Output is filtered so fields must appear in that text.
    """
    details: dict[str, Any] = {"ai_recovery_attempted": True}
    document = (resume_raw_text or "").strip()
    if not document:
        details["ai_recovery_error"] = "empty_resume_raw_text"
        return None, details

    try:
        from core.ai import is_provider_configured, parse_resume_with_llm
    except ImportError:
        details["ai_recovery_error"] = "llm_unavailable"
        return None, details

    if not is_provider_configured():
        details["ai_recovery_error"] = "llm_not_configured"
        logger.info("resume_ai_recovery_skipped reason=llm_not_configured")
        return None, details

    llm_fields = parse_resume_with_llm(document)
    grounded = ground_fields_in_resume_text(llm_fields or {}, document)
    details["ai_recovery_fields"] = bool(llm_fields)
    details["ai_recovery_grounded_fields"] = bool(grounded)
    narrative = _format_ai_recovery_narrative(grounded)
    if narrative:
        details["ai_recovery_source"] = "grounded_llm_on_resume_raw_text"
        return narrative, details

    details["ai_recovery_error"] = "llm_empty_or_ungrounded"
    return None, details


def persist_resume_ai_recovery_text(candidate: "Candidate", text: str) -> None:
    stripped = (text or "").strip()
    if not stripped:
        return
    if not stripped.startswith(AI_RECOVERY_MARKER):
        stripped = f"{AI_RECOVERY_MARKER}\n{stripped}"
    if (candidate.resume_ai_recovery_text or "").strip() == stripped:
        return
    candidate.resume_ai_recovery_text = stripped
    if not candidate.pk:
        return
    candidate.save(update_fields=["resume_ai_recovery_text", "updated_at"])


def clear_resume_derived_text(candidate: "Candidate") -> None:
    """Remove resume-derived stored text; does not touch profile fields or short_summary."""
    updates: list[str] = []
    if candidate.resume_raw_text:
        candidate.resume_raw_text = None
        updates.append("resume_raw_text")
    if candidate.resume_ai_recovery_text:
        candidate.resume_ai_recovery_text = None
        updates.append("resume_ai_recovery_text")
    if not updates:
        return
    if candidate.pk:
        updates.append("updated_at")
        candidate.save(update_fields=updates)


def sync_candidate_resume_text(
    candidate: "Candidate",
    *,
    force_from_file: bool = False,
    defer_ai_recovery: bool = False,
) -> dict[str, Any]:
    """
    Extract document text from the stored resume file and persist layers appropriately.

    Layer 1: ``resume_raw_text`` — deterministic document extraction only.
    Layer 2: ``resume_ai_recovery_text`` — grounded AI on the same ``resume_raw_text`` when rules fail.
    """
    outcome: dict[str, Any] = {
        "candidate_id": getattr(candidate, "pk", None),
        "force_from_file": force_from_file,
        "document_persisted": False,
        "ai_recovery_persisted": False,
    }
    if not candidate.resume:
        outcome["status"] = "no_resume_file"
        return outcome

    document_text, extract_details = _extract_document_text_from_file_field(candidate.resume)
    outcome.update({f"extract_{k}": v for k, v in extract_details.items() if k != "extraction_error"})
    if extract_details.get("extraction_error"):
        outcome["extraction_error"] = extract_details.get("extraction_error")
        logger.warning(
            "resume_document_extraction_failed candidate_id=%s file=%s error=%s",
            outcome["candidate_id"],
            extract_details.get("file_name"),
            extract_details.get("extraction_error"),
        )

    if not has_persistable_document_text(document_text):
        if force_from_file:
            candidate.resume_raw_text = None
            candidate.resume_ai_recovery_text = None
            if candidate.pk:
                candidate.save(update_fields=["resume_raw_text", "resume_ai_recovery_text", "updated_at"])
        outcome["status"] = "extraction_failed_no_text"
        logger.warning(
            "resume_document_text_empty candidate_id=%s len=%s force=%s",
            outcome["candidate_id"],
            len((document_text or "").strip()),
            force_from_file,
        )
        return outcome

    persist_resume_raw_text(candidate, document_text or "")
    stored_raw = (candidate.resume_raw_text or document_text or "").strip()
    outcome["document_persisted"] = True
    outcome["document_text_length"] = len(stored_raw)

    rules_ok, rules_reason = rules_extraction_is_sufficient(stored_raw)
    outcome["rules_sufficient"] = rules_ok
    outcome["rules_reason"] = rules_reason

    if rules_ok:
        candidate.resume_ai_recovery_text = None
        if candidate.pk:
            candidate.save(update_fields=["resume_ai_recovery_text", "updated_at"])
        outcome["status"] = "document_ok"
        logger.info(
            "resume_rules_extraction_sufficient candidate_id=%s len=%s reason=%s",
            outcome["candidate_id"],
            outcome["document_text_length"],
            rules_reason,
        )
        return outcome

    if defer_ai_recovery:
        outcome["status"] = "ai_recovery_deferred"
        outcome["ai_recovery_deferred"] = True
        logger.info(
            "resume_ai_recovery_deferred candidate_id=%s rules_reason=%s",
            outcome["candidate_id"],
            rules_reason,
        )
        return outcome

    narrative, ai_details = _attempt_grounded_ai_recovery_from_resume_raw_text(stored_raw)
    outcome.update(ai_details)

    if narrative:
        persist_resume_ai_recovery_text(candidate, narrative)
        outcome["status"] = "ai_recovery_ok"
        outcome["ai_recovery_persisted"] = True
        logger.info(
            "resume_ai_recovery_persisted candidate_id=%s source=%s",
            outcome["candidate_id"],
            ai_details.get("ai_recovery_source"),
        )
        return outcome

    candidate.resume_ai_recovery_text = None
    if candidate.pk:
        candidate.save(update_fields=["resume_ai_recovery_text", "updated_at"])
    outcome["status"] = "document_only_rules_weak"
    logger.warning(
        "resume_text_sync_no_ai_recovery candidate_id=%s rules_reason=%s ai_error=%s",
        outcome["candidate_id"],
        rules_reason,
        outcome.get("ai_recovery_error"),
    )
    return outcome


def complete_deferred_candidate_resume_ai_recovery(
    candidate: "Candidate",
    *,
    trigger: str = "deferred_ai_recovery",
) -> dict[str, Any]:
    """Run grounded AI recovery using persisted ``resume_raw_text`` (post-commit worker)."""
    outcome: dict[str, Any] = {"candidate_id": getattr(candidate, "pk", None), "trigger": trigger}
    stored_raw = (candidate.resume_raw_text or "").strip()
    if not stored_raw:
        outcome["status"] = "no_resume_raw_text"
        return outcome

    rules_ok, rules_reason = rules_extraction_is_sufficient(stored_raw)
    outcome["rules_sufficient"] = rules_ok
    outcome["rules_reason"] = rules_reason
    if rules_ok:
        outcome["status"] = "rules_sufficient_skip_ai"
        return outcome

    narrative, ai_details = _attempt_grounded_ai_recovery_from_resume_raw_text(stored_raw)
    outcome.update(ai_details)

    if narrative:
        persist_resume_ai_recovery_text(candidate, narrative)
        outcome["status"] = "ai_recovery_ok"
        outcome["ai_recovery_persisted"] = True
    else:
        candidate.resume_ai_recovery_text = None
        if candidate.pk:
            candidate.save(update_fields=["resume_ai_recovery_text", "updated_at"])
        outcome["status"] = "document_only_rules_weak"

    from apps.candidates.services.candidate_short_summary import (
        dispatch_refresh_candidate_short_summary,
        has_short_summary_inputs,
    )

    if has_short_summary_inputs(candidate):
        dispatch_refresh_candidate_short_summary(candidate.pk, trigger=trigger)
    return outcome


def dispatch_candidate_resume_ai_recovery(candidate_id: int, *, trigger: str) -> None:
    from apps.candidates.task_dispatch import dispatch_task_after_commit
    from apps.candidates.tasks import complete_candidate_resume_ai_recovery_task

    dispatch_task_after_commit(
        complete_candidate_resume_ai_recovery_task,
        args=(candidate_id,),
        kwargs={"trigger": trigger},
        logger=logger,
        failure_event="failed_to_dispatch_candidate_resume_ai_recovery",
        context={"candidate_id": candidate_id, "trigger": trigger},
    )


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

    storage = getattr(file_field, "storage", None)
    storage_exists = getattr(storage, "exists", None)
    storage_open = getattr(storage, "open", None)

    try:
        if storage_key and callable(storage_exists):
            if not storage_exists(storage_key):
                details["storage_missing"] = True
                details["storage_key"] = storage_key
                logger.warning(
                    "ats_storage_object_missing resource=%s storage_key=%s",
                    resource_label,
                    storage_key,
                )
                return None, parser, details

        if storage_key and storage is not None and callable(storage_open):
            with storage_open(storage_key, "rb") as stream:
                if not getattr(stream, "name", None):
                    try:
                        stream.name = storage_key
                    except AttributeError:
                        pass
                text = extract_document_text(
                    stream,
                    supported_extensions=supported_extensions,
                    unsupported_message=f"Unsupported {resource_label} format.",
                )
        else:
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


def _resume_text_from_file_extraction(
    candidate: Candidate,
    text: str | None,
    extract_details: dict[str, Any],
) -> tuple[str | None, str | None, dict[str, Any]]:
    details: dict[str, Any] = {
        "resume_exists": bool(getattr(candidate, "resume", None)),
        "resume_raw_text_length": _text_length(getattr(candidate, "resume_raw_text", None)),
        "resume_ai_recovery_length": _text_length(getattr(candidate, "resume_ai_recovery_text", None)),
    }
    details.update(extract_details)
    details["source"] = "resume_file_extraction"
    profile_summary = synthesize_candidate_text_from_fields(candidate)

    if text and text.strip():
        if profile_summary:
            return (
                f"Candidate Profile Overview:\n{profile_summary}\n\nResume Details:\n{text}",
                None,
                details,
            )
        return text, None, details
    if extract_details.get("storage_missing"):
        return None, ats_errors.RESUME_TEXT_EXTRACTION_FAILED, details
    if extract_details.get("extraction_error"):
        return None, ats_errors.RESUME_TEXT_EXTRACTION_FAILED, details
    return None, ats_errors.RESUME_TEXT_EMPTY, details


def resolve_resume_text(
    candidate: Candidate,
    *,
    cached_file_extraction: tuple[str | None, dict[str, Any]] | None = None,
) -> tuple[str | None, str | None, dict[str, Any]]:
    """
    Resolve resume plain text.

    Combines latest candidate profile fields with resume document text so edits to
    skills, experience, location, CTC, or notice period immediately update ATS scores.
    """
    details: dict[str, Any] = {
        "resume_exists": bool(getattr(candidate, "resume", None)),
        "resume_raw_text_length": _text_length(getattr(candidate, "resume_raw_text", None)),
        "resume_ai_recovery_length": _text_length(getattr(candidate, "resume_ai_recovery_text", None)),
    }

    raw = (getattr(candidate, "resume_raw_text", None) or "").strip()
    ai_recovery = (getattr(candidate, "resume_ai_recovery_text", None) or "").strip()
    profile_summary = synthesize_candidate_text_from_fields(candidate)

    if raw:
        details["source"] = "resume_raw_text"
        if profile_summary:
            return f"Candidate Profile Overview:\n{profile_summary}\n\nResume Details:\n{raw}", None, details
        return raw, None, details

    if ai_recovery:
        details["source"] = "resume_ai_recovery"
        if profile_summary:
            return f"Candidate Profile Overview:\n{profile_summary}\n\nResume Details:\n{ai_recovery}", None, details
        return ai_recovery, None, details

    if candidate.resume:
        if cached_file_extraction is not None:
            cached_text, cached_details = cached_file_extraction
            return _resume_text_from_file_extraction(candidate, cached_text, cached_details)

        text, _, extract_details = _extract_text_from_file_field(
            candidate.resume,
            supported_extensions=RESUME_EXTENSIONS,
            resource_label="resume",
        )
        return _resume_text_from_file_extraction(candidate, text, extract_details)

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


def clear_jd_raw_text(job: JobDescription) -> None:
    """Clear persisted JD text when the source file is removed."""
    if not (job.jd_raw_text or "").strip():
        return
    job.jd_raw_text = ""
    if not job.pk:
        return
    job.save(update_fields=["jd_raw_text", "updated_at"])


def extract_and_persist_resume_raw_text(
    candidate: Candidate,
    *,
    force_from_file: bool = False,
) -> tuple[str | None, str | None, dict[str, Any]]:
    """
    Resolve resume text for ATS. Persists document text when missing unless ``force_from_file``.

    Candidate create/update should call ``sync_candidate_resume_text(..., force_from_file=True)`` instead.
    """
    if force_from_file:
        sync_candidate_resume_text(candidate, force_from_file=True)
        return resolve_resume_text(candidate)

    raw = (getattr(candidate, "resume_raw_text", None) or "").strip()
    if raw or (getattr(candidate, "resume_ai_recovery_text", None) or "").strip():
        return resolve_resume_text(candidate)

    if candidate.resume:
        document_text, extract_details = _extract_document_text_from_file_field(candidate.resume)
        if has_persistable_document_text(document_text):
            persist_resume_raw_text(candidate, document_text or "")
            return resolve_resume_text(candidate)
        return resolve_resume_text(
            candidate,
            cached_file_extraction=(document_text, extract_details),
        )

    return resolve_resume_text(candidate)


def extract_and_persist_jd_raw_text(job: JobDescription) -> tuple[str | None, str | None, dict[str, Any]]:
    text, error_code, details = resolve_jd_text(job)
    if text and details.get("source") in ("jd_file_extraction", "structured_fields"):
        persist_jd_raw_text(job, text)
    return text, error_code, details
