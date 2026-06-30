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


def _job_skill_fallback_text(job: JobDescription) -> str:
    return str(job.client_job_designation or "") + " " + " ".join(job.key_responsibilities or [])


def _score_mandatory_skills(
    candidate: Candidate,
    job: JobDescription,
    *,
    max_score: int,
    config: JobMatchScoringConfig,
) -> Tuple[int, float, Dict[str, Any]]:
    required = job.mandatory_skills if isinstance(job.mandatory_skills, list) else []
    points, ratio = calculate_skills_score(
        candidate.skills or [],
        required,
        max_score,
        fallback_text=_job_skill_fallback_text(job),
        rules=config.skills,
    )
    meta: Dict[str, Any] = {"match_ratio": round_ratio(ratio)}
    if required:
        meta["required_count"] = len(required)
        meta["matched_count"] = int(round(ratio * len(required)))
    return points, ratio, meta


def _score_optional_skills(
    candidate: Candidate,
    job: JobDescription,
    *,
    max_score: int,
    config: JobMatchScoringConfig,
) -> Tuple[int, Dict[str, Any]]:
    optional = job.optional_skills if isinstance(job.optional_skills, list) else []
    points, ratio = calculate_skills_score(
        candidate.skills or [],
        optional,
        max_score,
        fallback_text=_job_skill_fallback_text(job),
        rules=config.skills,
    )
    return points, {"match_ratio": round_ratio(ratio)}


def _over_qualified_ratio(over_by: float, config: JobMatchScoringConfig) -> float:
    for tier in config.experience.over_qualified_tiers:
        if over_by <= tier.max_over_years:
            return tier.score_ratio
    return config.experience.over_qualified_tiers[-1].score_ratio


def _score_experience(
    candidate: Candidate,
    job: JobDescription,
    *,
    max_score: int,
    config: JobMatchScoringConfig,
) -> int:
    rules = config.experience
    if job.experience_min is None and job.experience_max is None:
        return max_score
    if candidate.years_of_experience is None:
        return int(max_score * rules.underqualified_score_ratio)

    c_exp = float(candidate.years_of_experience)
    j_min = float(job.experience_min) if job.experience_min is not None else 0.0
    j_max = float(job.experience_max) if job.experience_max is not None else rules.open_ended_max_years

    if j_min <= c_exp <= j_max:
        return max_score
    if c_exp < j_min:
        return int(max_score * rules.underqualified_score_ratio)

    over_by = c_exp - j_max
    return int(max_score * _over_qualified_ratio(over_by, config))


def _score_salary(
    candidate: Candidate,
    job: JobDescription,
    *,
    max_score: int,
    config: JobMatchScoringConfig,
) -> int:
    rules = config.salary
    if job.salary_max is None:
        return max_score
    if candidate.expected_ctc is None:
        return int(max_score * rules.unknown_ctc_score_ratio)

    expected = float(candidate.expected_ctc)
    budget_max = float(job.salary_max)
    if expected <= budget_max:
        return max_score

    diff = expected - budget_max
    penalty_ratio = min(rules.max_penalty_ratio, diff / budget_max)
    return max(0, int(max_score * (1.0 - penalty_ratio)))


def _score_location(
    candidate: Candidate,
    job: JobDescription,
    *,
    max_score: int,
    config: JobMatchScoringConfig,
) -> int:
    rules = config.location
    job_loc = normalize_text(job.job_location)
    if not job_loc:
        return int(max_score * rules.empty_job_location_score_ratio)

    cand_loc = normalize_text(candidate.current_location)
    pref_loc = normalize_text(candidate.preferred_location)

    if contains_any_keyword(job_loc, rules.remote_keywords):
        return max_score
    if (cand_loc and job_loc in cand_loc) or (pref_loc and job_loc in pref_loc):
        return max_score
    if cand_loc and (cand_loc in job_loc or pref_loc and pref_loc in job_loc):
        return int(max_score * rules.partial_match_score_ratio)
    return 0


def _score_notice_period(
    candidate: Candidate,
    *,
    max_score: int,
    config: JobMatchScoringConfig,
) -> int:
    rules = config.notice_period
    if not candidate.notice_period:
        return int(max_score * rules.unknown_score_ratio)

    np = normalize_text(candidate.notice_period)
    for rule in rules.keyword_rules:
        if matches_notice_period_keyword(np, rule.keywords):
            return int(max_score * rule.score_ratio)
    return int(max_score * rules.no_match_score_ratio)


def _score_work_from_office(
    candidate: Candidate,
    job: JobDescription,
    *,
    max_score: int,
    config: JobMatchScoringConfig,
) -> int:
    rules = config.work_mode
    job_loc = normalize_text(job.job_location)
    job_type = normalize_text(str(job.job_type or ""))
    cand_pref = normalize_text(candidate.preferred_location)
    cand_loc = normalize_text(candidate.current_location)

    if contains_any_keyword(job_loc, rules.remote_keywords) or job_type in rules.remote_job_types:
        return max_score
    if contains_any_keyword(job_loc, rules.hybrid_keywords):
        if contains_any_keyword(cand_pref, rules.remote_keywords) and not contains_any_keyword(
            cand_loc, rules.remote_keywords
        ):
            return int(max_score * rules.hybrid_remote_pref_only_score_ratio)
        return max_score

    if contains_any_keyword(cand_pref, rules.remote_keywords) and not cand_loc:
        return int(max_score * rules.onsite_remote_pref_no_location_score_ratio)
    if (
        contains_any_keyword(cand_pref, rules.remote_keywords)
        and job_loc
        and job_loc not in cand_pref
    ):
        return int(max_score * rules.onsite_remote_pref_mismatch_score_ratio)
    return max_score


def _score_permanent_employee(
    job: JobDescription,
    *,
    max_score: int,
    config: JobMatchScoringConfig,
) -> int:
    rules = config.employment_type
    job_type = normalize_text(str(job.job_type or ""))
    if job_type in rules.full_score_types:
        return max_score
    if job_type in rules.reduced_score_types:
        return int(max_score * rules.reduced_score_ratio)
    return int(max_score * rules.default_score_ratio)


def _apply_mandatory_policy(
    total_score: int,
    *,
    mandatory_ratio: float,
    job_has_mandatory: bool,
    policy: MandatorySkillPolicy,
) -> Tuple[int, Dict[str, Any]]:
    if not policy.enabled or not job_has_mandatory:
        return total_score, {
            "mandatory_gate_triggered": False,
            "score_before_cap": total_score,
        }

    capped_score = total_score
    triggered = False
    if mandatory_ratio <= 0:
        capped_score = min(total_score, policy.zero_match_cap)
        triggered = capped_score < total_score
    elif mandatory_ratio < policy.partial_match_ratio:
        capped_score = min(total_score, policy.partial_match_cap)
        triggered = capped_score < total_score

    return capped_score, {
        "mandatory_gate_triggered": triggered,
        "score_before_cap": total_score,
        "mandatory_match_ratio": round_ratio(mandatory_ratio),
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
    weights = criteria_weight_map(config.criteria)
    feedback: Dict[str, Any] = {"scoring_version": ATS_JOB_MATCH_VERSION}
    total_score = 0
    mandatory_ratio = 0.0
    job_has_mandatory = bool(
        isinstance(job.mandatory_skills, list) and job.mandatory_skills
    )

    if weights.get("mandatory_skills"):
        w = weights["mandatory_skills"]
        pts, mandatory_ratio, meta = _score_mandatory_skills(candidate, job, max_score=w, config=config)
        total_score += pts
        feedback["mandatory_skills"] = feedback_line(pts, w)
        feedback["mandatory_skills_meta"] = meta

    if weights.get("optional_skills"):
        w = weights["optional_skills"]
        pts, meta = _score_optional_skills(candidate, job, max_score=w, config=config)
        total_score += pts
        feedback["optional_skills"] = feedback_line(pts, w)
        feedback["optional_skills_meta"] = meta

    if weights.get("experience"):
        w = weights["experience"]
        pts = _score_experience(candidate, job, max_score=w, config=config)
        total_score += pts
        feedback["experience"] = feedback_line(pts, w)

    if weights.get("salary"):
        w = weights["salary"]
        pts = _score_salary(candidate, job, max_score=w, config=config)
        total_score += pts
        feedback["salary"] = feedback_line(pts, w)

    if weights.get("location"):
        w = weights["location"]
        pts = _score_location(candidate, job, max_score=w, config=config)
        total_score += pts
        feedback["location"] = feedback_line(pts, w)

    if weights.get("notice_period"):
        w = weights["notice_period"]
        pts = _score_notice_period(candidate, max_score=w, config=config)
        total_score += pts
        feedback["notice_period"] = feedback_line(pts, w)

    if weights.get("work_from_office"):
        w = weights["work_from_office"]
        pts = _score_work_from_office(candidate, job, max_score=w, config=config)
        total_score += pts
        feedback["work_from_office"] = feedback_line(pts, w)

    if weights.get("permanent_employee"):
        w = weights["permanent_employee"]
        pts = _score_permanent_employee(job, max_score=w, config=config)
        total_score += pts
        feedback["permanent_employee"] = feedback_line(pts, w)

    total_score = max(0, min(JOB_MATCH_TOTAL_POINTS, total_score))
    final_score, policy_meta = _apply_mandatory_policy(
        total_score,
        mandatory_ratio=mandatory_ratio,
        job_has_mandatory=job_has_mandatory,
        policy=config.mandatory_policy,
    )
    feedback.update(policy_meta)
    feedback["total_score"] = f"{final_score}/{JOB_MATCH_TOTAL_POINTS}"

    return final_score, feedback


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
