"""
ATS calculation engine — reads configuration and returns scores. No hardcoded business rules.
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Dict, List, Tuple

from apps.candidates.ats.config import (
    DEFAULT_JOB_MATCH_CONFIG,
    DEFAULT_PROFILE_CONFIG,
    JobMatchScoringConfig,
    MandatorySkillPolicy,
    ProfileScoringConfig,
    criteria_weight_map,
)
from apps.candidates.ats.constants import (
    ATS_JOB_MATCH_VERSION,
    ATS_PROFILE_VERSION,
    JOB_MATCH_TOTAL_POINTS,
    PROFILE_MISSING_SUFFIX,
    PROFILE_PRESENT_SUFFIX,
    SCORE_DECIMAL_PLACES,
)
from apps.candidates.ats.helpers import (
    calculate_skills_score,
    contains_any_keyword,
    feedback_line,
    matches_notice_period_keyword,
    normalize_text,
    round_ratio,
)
from apps.candidates.models import Candidate
from apps.jobs.models import JobDescription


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


def calculate_job_match_ats_score(
    candidate: Candidate,
    job: JobDescription,
    *,
    config: JobMatchScoringConfig = DEFAULT_JOB_MATCH_CONFIG,
) -> Tuple[int, Dict[str, Any]]:
    # Only use Node.js LLM Adjustment Engine logic
    if hasattr(candidate, 'resume_raw_text') and hasattr(job, 'jd_raw_text'):
        if candidate.resume_raw_text and job.jd_raw_text:
            try:
                from apps.candidates.ats.llm_scoring import llm_scoring_service
                from apps.candidates.ats.adjustment import calculate_score_adjustment
                llm_feedback = llm_scoring_service.score_resume_against_jd(
                    candidate.resume_raw_text, 
                    job.jd_raw_text
                )
                if llm_feedback and "score" in llm_feedback:
                    base_score = float(llm_feedback.get("score", 0))
                    gaps = llm_feedback.get("gaps", [])
                    missing_keywords = llm_feedback.get("missingKeywords", [])
                    improvements = llm_feedback.get("improvements", [])
                    
                    adj_result = calculate_score_adjustment(
                        base_score=base_score,
                        gaps=gaps,
                        missing_keywords=missing_keywords,
                        improvements=improvements
                    )
                    
                    final_score = int(adj_result["finalScore"])
                    llm_feedback["adjustment_details"] = adj_result
                    return final_score, llm_feedback
            except Exception as e:
                import logging
                logging.getLogger(__name__).warning(f"LLM scoring failed: {e}")
                return 0, {
                    "error": "LLM API Failure",
                    "matchReason": "The AI could not score this candidate because the external AI service failed or timed out. Please try again later.",
                    "scoring_version": ATS_JOB_MATCH_VERSION
                }

    # No fallback heuristic rules; return 0 if raw text is missing
    return 0, {
        "error": "Missing Required Text",
        "matchReason": "The AI could not score this candidate because either the Resume or Job Description text could not be extracted.",
        "scoring_version": ATS_JOB_MATCH_VERSION
    }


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
