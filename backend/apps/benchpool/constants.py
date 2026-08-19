"""Storage paths and module-level constants for Bench Pool."""

from core.storage_paths import build_dated_storage_path

RESUME_FOLDER = "benchpool_resumes"
OFFER_LETTER_FOLDER = "benchpool_offer_letters"

# Reserved for a future optional FK to apps.candidates.Candidate (not used in Phase 1).
FUTURE_CANDIDATE_LINK_FIELD = "candidate_id"


def benchpool_resume_upload_path(instance, filename: str) -> str:
    return build_dated_storage_path(RESUME_FOLDER, filename)


def benchpool_offer_letter_upload_path(instance, filename: str) -> str:
    return build_dated_storage_path(OFFER_LETTER_FOLDER, filename)
