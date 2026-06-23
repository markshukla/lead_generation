"""
Candidate service layer package.

Keep this module lightweight for multiprocessing ``spawn`` safety. Import
concrete modules directly in application code, e.g.::

    from apps.candidates.services.resume_service import parse_resume_upload

Legacy ``from apps.candidates.services import create_candidate`` continues to
work via lazy attribute loading.
"""

from __future__ import annotations

import importlib
from typing import Any

__all__ = [
    "apply_candidate_status_from_interview_qna",
    "create_candidate",
    "export_candidates_csv",
    "infer_job_link_source_for_write",
    "link_candidate_to_job_description",
    "sync_recruiter_job_links",
    "remove_candidate_from_job_shortlist",
    "restore_job_shortlist_membership",
    "parse_resume_upload",
    "parse_resumes_bulk",
    "resume_bulk_upload_drafts",
    "sync_candidate_pipeline_status",
    "update_candidate",
    "update_candidate_status",
]

_LAZY_EXPORTS: dict[str, tuple[str, str]] = {
    "create_candidate": ("apps.candidates.services.candidate_service", "create_candidate"),
    "update_candidate": ("apps.candidates.services.candidate_service", "update_candidate"),
    "infer_job_link_source_for_write": (
        "apps.candidates.services.candidate_service",
        "infer_job_link_source_for_write",
    ),
    "link_candidate_to_job_description": (
        "apps.candidates.services.candidate_service",
        "link_candidate_to_job_description",
    ),
    "sync_recruiter_job_links": (
        "apps.candidates.services.candidate_service",
        "sync_recruiter_job_links",
    ),
    "remove_candidate_from_job_shortlist": (
        "apps.candidates.services.candidate_service",
        "remove_candidate_from_job_shortlist",
    ),
    "restore_job_shortlist_membership": (
        "apps.candidates.services.candidate_service",
        "restore_job_shortlist_membership",
    ),
    "update_candidate_status": (
        "apps.candidates.services.candidate_service",
        "update_candidate_status",
    ),
    "resume_bulk_upload_drafts": (
        "apps.candidates.services.candidate_service",
        "resume_bulk_upload_drafts",
    ),
    "export_candidates_csv": (
        "apps.candidates.services.candidate_service",
        "export_candidates_csv",
    ),
    "sync_candidate_pipeline_status": (
        "apps.candidates.services.candidate_status_pipeline",
        "sync_candidate_pipeline_status",
    ),
    "apply_candidate_status_from_interview_qna": (
        "apps.candidates.services.candidate_status_pipeline",
        "apply_candidate_status_from_interview_qna",
    ),
    "parse_resume_upload": ("apps.candidates.services.resume_service", "parse_resume_upload"),
    "parse_resumes_bulk": ("apps.candidates.services.resume_service", "parse_resumes_bulk"),
}


def __getattr__(name: str) -> Any:
    target = _LAZY_EXPORTS.get(name)
    if target is None:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    module_path, attr_name = target
    module = importlib.import_module(module_path)
    value = getattr(module, attr_name)
    globals()[name] = value
    return value
