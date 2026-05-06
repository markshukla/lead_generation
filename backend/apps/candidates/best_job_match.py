"""
Map JobDescription rows to candidate list filter params used by ``apply_candidate_filters``.

Best-match behaviour (both applied together = AND):

1. **Job title** — Prefer ``industry_designation``, then ``client_job_designation``.
   Exposed as ``designation`` → substring against current_designation, industry_designation,
   designation_applied_for, current_title. A small set of **whole-word typo variants**
   (e.g. Senior/Seniour) is OR'd, and when ``designation_fuzzy`` is set (best-match only),
   **PostgreSQL trigram similarity** adds dynamic typo tolerance (see settings
   ``BEST_MATCH_DESIGNATION_*``).

2. **Experience floor only** — If ``job.experience_min`` is set, ``years_exp_min`` enforces
   ``candidate.years_of_experience >= job.experience_min``. ``job.experience_max`` is never
   used for best-match (no upper bound).

Extend ``MATCH_RULES`` or ``apply_candidate_filters`` when adding dimensions.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from apps.jobs.models import JobDescription

MatchRule = Callable[[JobDescription], dict[str, Any] | None]


def _job_title_rule(job: JobDescription) -> dict[str, Any] | None:
    """Role/title string from JD (industry designation preferred, then client title)."""
    text = (job.industry_designation or job.client_job_designation or "").strip()
    if not text:
        return None
    return {"designation": text}


def _experience_min_only_rule(job: JobDescription) -> dict[str, Any] | None:
    """Minimum years only; experience_max on the JD is intentionally ignored."""
    if job.experience_min is None:
        return None
    return {"years_exp_min": job.experience_min}


MATCH_RULES: list[MatchRule] = [
    _job_title_rule,
    _experience_min_only_rule,
]


def build_match_params(job: JobDescription) -> dict[str, Any]:
    """Flatten rule outputs into one dict for ``apply_candidate_filters``."""
    merged: dict[str, Any] = {}
    for rule in MATCH_RULES:
        part = rule(job)
        if part:
            merged.update(part)
    if merged.get("designation"):
        merged["designation_fuzzy"] = "1"
    return merged


def match_params_nonempty(params: dict[str, Any]) -> bool:
    """True when at least one filter would narrow the candidate pool."""
    return bool(params)


def describe_match(job: JobDescription) -> list[str]:
    """Human-readable lines for UI tooltips / batch meta (title first, then experience)."""
    lines: list[str] = []
    d = (job.industry_designation or job.client_job_designation or "").strip()
    if d:
        lines.append(f"Role/title overlaps: {d}")
    else:
        lines.append("Job has no role/title on file")
    if job.experience_min is not None:
        lines.append(f"Experience: ≥ {job.experience_min} yrs (JD max ignored for matching)")
    return lines
