"""
Structured ATS scoring error codes and feedback payloads.
"""

from __future__ import annotations

from typing import Any

from apps.candidates.ats.constants import ATS_JOB_MATCH_VERSION

# ---------------------------------------------------------------------------
# Error codes — stable identifiers for frontend + logging
# ---------------------------------------------------------------------------

RESUME_NOT_UPLOADED = "RESUME_NOT_UPLOADED"
RESUME_TEXT_EXTRACTION_FAILED = "RESUME_TEXT_EXTRACTION_FAILED"
RESUME_TEXT_EMPTY = "RESUME_TEXT_EMPTY"

JD_NOT_UPLOADED = "JD_NOT_UPLOADED"
JD_TEXT_EXTRACTION_FAILED = "JD_TEXT_EXTRACTION_FAILED"
JD_TEXT_EMPTY = "JD_TEXT_EMPTY"

GEMINI_API_KEY_MISSING = "GEMINI_API_KEY_MISSING"
GEMINI_AUTH_FAILED = "GEMINI_AUTH_FAILED"
GEMINI_TIMEOUT = "GEMINI_TIMEOUT"
GEMINI_RATE_LIMIT = "GEMINI_RATE_LIMIT"
GEMINI_MODEL_UNAVAILABLE = "GEMINI_MODEL_UNAVAILABLE"
GEMINI_INTERNAL_ERROR = "GEMINI_INTERNAL_ERROR"
GEMINI_INVALID_RESPONSE = "GEMINI_INVALID_RESPONSE"

ATS_SCORING_FAILED = "ATS_SCORING_FAILED"
DATABASE_ERROR = "DATABASE_ERROR"


ERROR_CATALOG: dict[str, dict[str, Any]] = {
    RESUME_NOT_UPLOADED: {
        "title": "Resume Not Uploaded",
        "message": "No resume file is attached to this candidate.",
        "suggested_fix": [
            "Open the candidate profile and upload a resume.",
            "Supported formats: PDF, DOCX, TXT.",
        ],
    },
    RESUME_TEXT_EXTRACTION_FAILED: {
        "title": "Resume Text Extraction Failed",
        "message": "A resume file exists but text could not be extracted.",
        "suggested_fix": [
            "Upload a searchable PDF (not a scanned image).",
            "Re-upload the resume or replace it with a DOCX/TXT version.",
        ],
    },
    RESUME_TEXT_EMPTY: {
        "title": "Resume Text Empty",
        "message": "The resume file contains no extractable text.",
        "suggested_fix": [
            "Upload a searchable PDF with selectable text.",
            "Avoid image-only or scanned PDFs without OCR.",
        ],
    },
    JD_NOT_UPLOADED: {
        "title": "Job Description Not Uploaded",
        "message": "No job description document is attached to this job.",
        "suggested_fix": [
            "Open the job and upload a job description file.",
            "Or paste JD text when creating/editing the job.",
        ],
    },
    JD_TEXT_EXTRACTION_FAILED: {
        "title": "Job Description Extraction Failed",
        "message": "A JD file exists but text could not be extracted.",
        "suggested_fix": [
            "Re-upload the job description as PDF, DOCX, or TXT.",
            "Open the job and click reprocess if available.",
        ],
    },
    JD_TEXT_EMPTY: {
        "title": "Job Description Text Empty",
        "message": "The job description file contains no readable text.",
        "suggested_fix": [
            "Upload a searchable JD document.",
            "Ensure the JD is not a blank or image-only file.",
        ],
    },
    GEMINI_API_KEY_MISSING: {
        "title": "AI Scoring Unavailable",
        "message": "The Gemini API key is not configured on the server.",
        "suggested_fix": [
            "Ask your administrator to set GEMINI_API_KEY in the backend environment.",
            "Restart the backend after updating the key.",
        ],
    },
    GEMINI_AUTH_FAILED: {
        "title": "AI Authentication Failed",
        "message": "Gemini rejected the API credentials.",
        "suggested_fix": [
            "Verify GEMINI_API_KEY is valid and has not expired.",
            "Check billing and API access in Google AI Studio.",
        ],
    },
    GEMINI_TIMEOUT: {
        "title": "AI Scoring Timed Out",
        "message": "The Gemini scoring request timed out.",
        "suggested_fix": [
            "Try again in a few moments.",
            "If this persists, contact your administrator.",
        ],
    },
    GEMINI_RATE_LIMIT: {
        "title": "AI Rate Limit Reached",
        "message": "Gemini rate limit was exceeded.",
        "suggested_fix": [
            "Wait a few minutes and refresh scores.",
            "Reduce bulk scoring frequency if running many jobs.",
        ],
    },
    GEMINI_MODEL_UNAVAILABLE: {
        "title": "Gemini model unavailable",
        "message": "The configured Gemini model is unavailable. Please contact your administrator.",
        "suggested_fix": [
            "Verify the Gemini model configuration.",
        ],
    },
    GEMINI_INTERNAL_ERROR: {
        "title": "AI Service Error",
        "message": "Gemini returned an internal error.",
        "suggested_fix": [
            "Try again later.",
            "Contact support if the error persists.",
        ],
    },
    GEMINI_INVALID_RESPONSE: {
        "title": "AI Response Invalid",
        "message": "Gemini returned a response that could not be parsed.",
        "suggested_fix": [
            "Retry scoring.",
            "If this repeats, contact support with the candidate and job IDs.",
        ],
    },
    ATS_SCORING_FAILED: {
        "title": "ATS Scoring Failed",
        "message": "An unexpected error occurred during ATS scoring.",
        "suggested_fix": [
            "Retry by updating the candidate or job.",
            "Contact support if the issue continues.",
        ],
    },
    DATABASE_ERROR: {
        "title": "Database Error",
        "message": "Could not read required scoring data from the database.",
        "suggested_fix": [
            "Ensure database migrations are applied.",
            "Contact your administrator.",
        ],
    },
}


def build_ats_error_feedback(
    code: str,
    *,
    candidate_id: int | None = None,
    job_id: int | None = None,
    details: dict[str, Any] | None = None,
    message_override: str | None = None,
) -> dict[str, Any]:
    """Build a structured error payload persisted in ``ats_feedback``."""
    catalog = ERROR_CATALOG.get(code, ERROR_CATALOG[ATS_SCORING_FAILED])
    message = message_override or catalog["message"]
    suggested = catalog.get("suggested_fix", [])

    feedback: dict[str, Any] = {
        "code": code,
        "error": catalog["title"],
        "title": catalog["title"],
        "message": message,
        "matchReason": message,
        "suggested_fix": suggested,
        "scoring_version": ATS_JOB_MATCH_VERSION,
        "normalized_score": 0.0,
        "raw_score": 0,
    }
    if candidate_id is not None:
        feedback["candidate_id"] = candidate_id
    if job_id is not None:
        feedback["job_id"] = job_id
    if details:
        feedback["details"] = details
    return feedback
