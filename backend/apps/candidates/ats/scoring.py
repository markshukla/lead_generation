"""
ATS calculation engine — reads configuration and returns scores. No hardcoded business rules.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Dict, Tuple

from apps.candidates.ats import errors as ats_errors
from apps.candidates.ats.config import (
    DEFAULT_JOB_MATCH_CONFIG,
    DEFAULT_PROFILE_CONFIG,
    JobMatchScoringConfig,
    ProfileScoringConfig,
)
from apps.candidates.ats.constants import (
    ATS_JOB_MATCH_VERSION,
    ATS_PROFILE_VERSION,
    PROFILE_MISSING_SUFFIX,
    PROFILE_PRESENT_SUFFIX,
    SCORE_DECIMAL_PLACES,
)
from apps.candidates.ats.text_sources import (
    extract_and_persist_jd_raw_text,
    extract_and_persist_resume_raw_text,
)
from apps.candidates.models import Candidate
from apps.jobs.models import JobDescription

logger = logging.getLogger(__name__)


def build_candidate_ats_profile(score: int, feedback: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "score": int(score),
        "feedback": feedback,
        "version": ATS_PROFILE_VERSION,
        "calculated_at": datetime.now(timezone.utc).isoformat(),
    }


def _profile_criterion_present(candidate: Candidate, presence_check: str) -> bool:
    checks = {
        "skills_nonempty": lambda: bool(candidate.skills and len(candidate.skills) > 0),
        "experience_set": lambda: candidate.years_of_experience is not None,
        "compensation_set": lambda: bool(candidate.expected_ctc or candidate.current_ctc),
        "location_set": lambda: bool(candidate.current_location or candidate.preferred_location),
        "notice_period_set": lambda: bool(candidate.notice_period),
        "contact_set": lambda: bool(candidate.phone or candidate.primary_email),
    }
    checker = checks.get(presence_check)
    return checker() if checker else False


def calculate_candidate_profile_ats_score(
    candidate: Candidate,
    *,
    config: ProfileScoringConfig = DEFAULT_PROFILE_CONFIG,
) -> Tuple[int, Dict[str, Any]]:
    feedback: Dict[str, Any] = {}
    total_score = 0

    for criterion in config.criteria:
        present = _profile_criterion_present(candidate, criterion.presence_check)
        if present:
            total_score += criterion.weight
            feedback[criterion.key] = (
                f"{criterion.weight}/{criterion.weight} {PROFILE_PRESENT_SUFFIX}"
            )
        else:
            feedback[criterion.key] = f"0/{criterion.weight} {PROFILE_MISSING_SUFFIX}"

    return total_score, feedback


def _build_text_resolution_error(
    *,
    resume_code: str | None,
    resume_details: dict,
    jd_code: str | None,
    jd_details: dict,
    candidate: Candidate,
    job: JobDescription,
) -> Tuple[int, Dict[str, Any]]:
    """Prefer resume-side error when both fail; otherwise return the specific side."""
    candidate_id = getattr(candidate, "pk", None)
    job_id = getattr(job, "pk", None)

    if resume_code:
        logger.warning(
            "ats_scoring_resume_text_unavailable candidate_id=%s job_id=%s code=%s details=%s",
            candidate_id,
            job_id,
            resume_code,
            resume_details,
        )
        return 0, ats_errors.build_ats_error_feedback(
            resume_code,
            candidate_id=candidate_id,
            job_id=job_id,
            details=resume_details,
        )

    if jd_code:
        logger.warning(
            "ats_scoring_jd_text_unavailable candidate_id=%s job_id=%s code=%s details=%s",
            candidate_id,
            job_id,
            jd_code,
            jd_details,
        )
        return 0, ats_errors.build_ats_error_feedback(
            jd_code,
            candidate_id=candidate_id,
            job_id=job_id,
            details=jd_details,
        )

    return 0, ats_errors.build_ats_error_feedback(
        ats_errors.ATS_SCORING_FAILED,
        candidate_id=candidate_id,
        job_id=job_id,
    )


def calculate_job_match_ats_score(
    candidate: Candidate,
    job: JobDescription,
    *,
    config: JobMatchScoringConfig = DEFAULT_JOB_MATCH_CONFIG,
) -> Tuple[int, Dict[str, Any]]:
    candidate_id = getattr(candidate, "pk", None)
    job_id = getattr(job, "pk", None)

    resume_text, resume_code, resume_details = extract_and_persist_resume_raw_text(candidate)
    jd_text, jd_code, jd_details = extract_and_persist_jd_raw_text(job)

    logger.info(
        "ats_scoring_inputs candidate_id=%s job_id=%s resume_len=%s jd_len=%s "
        "resume_source=%s jd_source=%s",
        candidate_id,
        job_id,
        len(resume_text or ""),
        len(jd_text or ""),
        resume_details.get("source"),
        jd_details.get("source"),
    )

    if resume_code or jd_code:
        return _build_text_resolution_error(
            resume_code=resume_code,
            resume_details=resume_details,
            jd_code=jd_code,
            jd_details=jd_details,
            candidate=candidate,
            job=job,
        )

    from apps.candidates.ats.adjustment import calculate_score_adjustment
    from apps.candidates.ats.llm_scoring import llm_scoring_service

    llm_feedback = llm_scoring_service.score_resume_against_jd(
        resume_text,
        jd_text,
        candidate_id=candidate_id,
        job_id=job_id,
    )

    if llm_feedback.get("code"):
        logger.warning(
            "ats_scoring_llm_error candidate_id=%s job_id=%s code=%s",
            candidate_id,
            job_id,
            llm_feedback.get("code"),
        )
        return 0, llm_feedback

    if not llm_feedback or "score" not in llm_feedback:
        logger.error(
            "ats_scoring_llm_empty_response candidate_id=%s job_id=%s",
            candidate_id,
            job_id,
        )
        return 0, ats_errors.build_ats_error_feedback(
            ats_errors.GEMINI_INVALID_RESPONSE,
            candidate_id=candidate_id,
            job_id=job_id,
        )

    try:
        base_score = float(llm_feedback.get("score", 0))
        gaps = llm_feedback.get("gaps", [])
        missing_keywords = llm_feedback.get("missingKeywords", [])
        improvements = llm_feedback.get("improvements", [])

        adj_result = calculate_score_adjustment(
            base_score=base_score,
            gaps=gaps,
            missing_keywords=missing_keywords,
            improvements=improvements,
        )

        final_score = int(adj_result["finalScore"])
        llm_feedback["adjustment_details"] = {
            **adj_result,
            "baseScore": round(base_score),
        }

        sub_scores = llm_feedback.get("subScores", {})
        pct = final_score / 100.0 if final_score else 0.0
        mandatory = int(sub_scores.get("mandatorySkills", round(30 * pct)))
        optional = int(sub_scores.get("optionalSkills", round(10 * pct)))
        experience = int(sub_scores.get("experience", round(20 * pct)))
        salary = int(sub_scores.get("salary", round(15 * pct)))
        location = int(sub_scores.get("location", round(10 * pct)))
        notice = int(sub_scores.get("noticePeriod", round(5 * pct)))
        wfo = int(sub_scores.get("workFromOffice", round(5 * pct)))
        perm = int(sub_scores.get("permanentEmployee", round(5 * pct)))

        llm_feedback.update({
            "scoring_version": ATS_JOB_MATCH_VERSION,
            "mandatory_skills": f"{mandatory}/30",
            "mandatory_skills_meta": {"match_ratio": round(mandatory / 30.0, 2) if mandatory > 0 else 0},
            "optional_skills": f"{optional}/10",
            "optional_skills_meta": {"match_ratio": round(optional / 10.0, 2) if optional > 0 else 0},
            "experience": f"{experience}/20",
            "salary": f"{salary}/15",
            "location": f"{location}/10",
            "notice_period": f"{notice}/5",
            "work_from_office": f"{wfo}/5",
            "permanent_employee": f"{perm}/5",
            "mandatory_gate_triggered": False,
            "score_before_cap": final_score,
            "total_score": f"{final_score}/100",
            "normalized_score": final_score,
            "raw_score": final_score,
        })

        logger.info(
            "ats_scoring_success candidate_id=%s job_id=%s final_score=%s",
            candidate_id,
            job_id,
            final_score,
        )
        return final_score, llm_feedback

    except Exception as exc:
        logger.exception(
            "ats_scoring_adjustment_failed candidate_id=%s job_id=%s",
            candidate_id,
            job_id,
        )
        return 0, ats_errors.build_ats_error_feedback(
            ats_errors.ATS_SCORING_FAILED,
            candidate_id=candidate_id,
            job_id=job_id,
            details={"exception_type": type(exc).__name__, "exception_message": str(exc)},
        )


def calculate_job_match_ats_score_normalized(
    candidate: Candidate,
    job: JobDescription,
    *,
    config: JobMatchScoringConfig = DEFAULT_JOB_MATCH_CONFIG,
) -> Tuple[Decimal, Dict[str, Any], int]:
    score, feedback = calculate_job_match_ats_score(candidate, job, config=config)
    decimal_score = Decimal(str(score)).quantize(
        Decimal(SCORE_DECIMAL_PLACES), rounding=ROUND_HALF_UP
    )
    feedback["normalized_score"] = float(decimal_score)
    feedback["raw_score"] = score
    return decimal_score, feedback, score
