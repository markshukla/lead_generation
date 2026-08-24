"""
Candidate ATS module — configuration-driven scoring, persistence, and queries.
"""

from apps.candidates.ats.config import (
    DEFAULT_JOB_MATCH_CONFIG,
    DEFAULT_JOB_MATCH_CRITERIA,
    DEFAULT_MANDATORY_POLICY,
    DEFAULT_PROFILE_CONFIG,
    JOB_ATS_REFRESH_FIELDS,
    CriterionDefinition,
    JobMatchScoringConfig,
    MandatorySkillPolicy,
    ProfileScoringConfig,
    criteria_weight_map,
    validate_criteria_total,
    validate_profile_criteria_total,
)
from apps.candidates.ats.refresh import (
    job_update_affects_ats_scoring,
    refresh_active_job_link_scores_for_job,
)
from apps.candidates.ats.constants import (
    ATS_JOB_MATCH_VERSION,
    ATS_PROFILE_VERSION,
    JOB_MATCH_TOTAL_POINTS,
    PROFILE_TOTAL_POINTS,
)
from apps.candidates.ats.manager import (
    create_and_queue_new_job_link,
    dispatch_compute_job_link_ats_score,
    dispatch_refresh_candidate_job_scores,
    dispatch_refresh_job_candidate_scores,
    persist_job_link_ats_score,
    refresh_active_job_link_scores_for_candidate,
    score_and_persist_new_job_link,
)
from apps.candidates.ats.scoring import (
    build_candidate_ats_profile,
    calculate_candidate_profile_ats_score,
    calculate_job_match_ats_score,
    calculate_job_match_ats_score_normalized,
)
from apps.candidates.ats.selectors import annotate_job_ats_for_queryset

__all__ = [
    "ATS_JOB_MATCH_VERSION",
    "ATS_PROFILE_VERSION",
    "CriterionDefinition",
    "DEFAULT_JOB_MATCH_CONFIG",
    "DEFAULT_JOB_MATCH_CRITERIA",
    "DEFAULT_MANDATORY_POLICY",
    "DEFAULT_PROFILE_CONFIG",
    "JOB_ATS_REFRESH_FIELDS",
    "JOB_MATCH_TOTAL_POINTS",
    "JobMatchScoringConfig",
    "job_update_affects_ats_scoring",
    "MandatorySkillPolicy",
    "PROFILE_TOTAL_POINTS",
    "ProfileScoringConfig",
    "annotate_job_ats_for_queryset",
    "build_candidate_ats_profile",
    "calculate_candidate_profile_ats_score",
    "calculate_job_match_ats_score",
    "calculate_job_match_ats_score_normalized",
    "create_and_queue_new_job_link",
    "criteria_weight_map",
    "dispatch_compute_job_link_ats_score",
    "dispatch_refresh_candidate_job_scores",
    "dispatch_refresh_job_candidate_scores",
    "persist_job_link_ats_score",
    "refresh_active_job_link_scores_for_candidate",
    "refresh_active_job_link_scores_for_job",
    "score_and_persist_new_job_link",
    "validate_criteria_total",
    "validate_profile_criteria_total",
]
