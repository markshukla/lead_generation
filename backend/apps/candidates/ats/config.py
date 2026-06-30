"""
ATS business configuration — weights, thresholds, keywords, and scoring rules.

All ATS behavior changes should be made here, not in the scoring engine.
Designed for future loading from DB, tenant config, admin panel, JSON/YAML, or env.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import FrozenSet, Tuple

from apps.candidates.ats.constants import JOB_MATCH_TOTAL_POINTS, PROFILE_TOTAL_POINTS

# ---------------------------------------------------------------------------
# Job-match criterion weights (must sum to JOB_MATCH_TOTAL_POINTS)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class CriterionDefinition:
    key: str
    weight: int
    enabled: bool = True


DEFAULT_JOB_MATCH_CRITERIA: Tuple[CriterionDefinition, ...] = (
    CriterionDefinition("mandatory_skills", 30),
    CriterionDefinition("optional_skills", 10),
    CriterionDefinition("experience", 20),
    CriterionDefinition("salary", 15),
    CriterionDefinition("location", 10),
    CriterionDefinition("notice_period", 5),
    CriterionDefinition("work_from_office", 5),
    CriterionDefinition("permanent_employee", 5),
)


@dataclass(frozen=True)
class MandatorySkillPolicy:
    enabled: bool = True
    zero_match_cap: int = 25
    partial_match_ratio: float = 0.5
    partial_match_cap: int = 50


DEFAULT_MANDATORY_POLICY = MandatorySkillPolicy()


# ---------------------------------------------------------------------------
# Skills matching
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class SkillNormalizationRules:
    """Text cleanup applied before comparing two skill tokens."""

    replacements: Tuple[Tuple[str, str], ...] = (
        ("node.js", "nodejs"),
        ("node js", "nodejs"),
        ("react.js", "reactjs"),
        ("react js", "reactjs"),
        ("vue.js", "vuejs"),
        ("vue js", "vuejs"),
        ("c sharp", "csharp"),
        ("c#", "csharp"),
        ("c++", "cpp"),
        ("python 3", "python3"),
    )
    strip_chars: str = " .-_/"


@dataclass(frozen=True)
class SkillMatchingRules:
    """
    Skill equivalence rules. All skill names and thresholds live here — not in scoring.
    """

    normalization: SkillNormalizationRules = SkillNormalizationRules()
    synonym_groups: Tuple[Tuple[str, ...], ...] = (
        ("javascript", "js"),
        ("typescript", "ts"),
        ("postgresql", "postgres", "postgresq", "psql"),
        ("nodejs", "node"),
        ("python", "python3"),
        ("csharp", "c sharp"),
        ("kubernetes", "k8s"),
        ("amazon web services", "aws"),
        ("machine learning", "ml"),
    )
    false_positive_pairs: Tuple[Tuple[str, str], ...] = (
        ("java", "javascript"),
        ("sql", "nosql"),
        ("c", "cpp"),
        ("react", "reactive"),
        ("spring", "springboot"),
    )
    fuzzy_enabled: bool = True
    fuzzy_min_similarity: float = 0.83
    fuzzy_min_token_length: int = 4
    fuzzy_max_length_gap_ratio: float = 0.45


@dataclass(frozen=True)
class SkillPhraseExpansionRules:
    """ATS-only expansion for role-style JD phrases before skill matching."""

    ignored_words: Tuple[str, ...] = (
        "engineering",
        "engineer",
        "development",
        "developer",
        "experience",
        "preferred",
        "additional",
        "skill",
        "skills",
        "certification",
        "certifications",
    )
    min_token_length: int = 3
    alias_groups: Tuple[Tuple[str, ...], ...] = (
        (
            "devops engineering",
            "devops",
            "ci/cd",
            "jenkins",
            "github actions",
            "gitops",
            "argocd",
        ),
        (
            "infrastructure engineering",
            "infrastructure",
            "terraform",
            "ansible",
            "linux",
            "nginx",
        ),
        (
            "site reliability engineering",
            "sre",
            "prometheus",
            "grafana",
            "observability",
            "alerting",
        ),
        (
            "cloud platform engineering",
            "cloud platform",
            "aws",
            "azure",
            "gcp",
            "amazon web services",
        ),
    )


@dataclass(frozen=True)
class SkillsScoringRules:
    """Scoring behaviour when comparing candidate skills to JD skills."""

    matching: SkillMatchingRules = SkillMatchingRules()
    phrase_expansion: SkillPhraseExpansionRules = SkillPhraseExpansionRules()
    fallback_match_divisor: float = 3.0
    fallback_min_token_length: int = 3


DEFAULT_SKILLS_RULES = SkillsScoringRules()


# ---------------------------------------------------------------------------
# Experience
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class OverQualifiedTier:
    """Partial credit when candidate exceeds job experience_max by up to max_over_years."""

    max_over_years: float
    score_ratio: float


@dataclass(frozen=True)
class ExperienceScoringRules:
    open_ended_max_years: float = 99.0
    underqualified_score_ratio: float = 0.0
    over_qualified_tiers: Tuple[OverQualifiedTier, ...] = (
        OverQualifiedTier(max_over_years=1.0, score_ratio=1.0),
        OverQualifiedTier(max_over_years=3.0, score_ratio=0.75),
        OverQualifiedTier(max_over_years=float("inf"), score_ratio=0.5),
    )


DEFAULT_EXPERIENCE_RULES = ExperienceScoringRules()


# ---------------------------------------------------------------------------
# Salary / budget
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class SalaryScoringRules:
    unknown_ctc_score_ratio: float = 0.5
    max_penalty_ratio: float = 1.0


DEFAULT_SALARY_RULES = SalaryScoringRules()


# ---------------------------------------------------------------------------
# Location
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class LocationScoringRules:
    empty_job_location_score_ratio: float = 0.5
    partial_match_score_ratio: float = 0.7
    remote_keywords: Tuple[str, ...] = ("remote",)


DEFAULT_LOCATION_RULES = LocationScoringRules()


# ---------------------------------------------------------------------------
# Notice period
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class NoticePeriodKeywordRule:
    keywords: Tuple[str, ...]
    score_ratio: float


@dataclass(frozen=True)
class NoticePeriodScoringRules:
    unknown_score_ratio: float = 0.5
    no_match_score_ratio: float = 0.0
    keyword_rules: Tuple[NoticePeriodKeywordRule, ...] = (
        NoticePeriodKeywordRule(
            keywords=("immediate", "15", "30", "1 month"),
            score_ratio=1.0,
        ),
        NoticePeriodKeywordRule(
            keywords=("60", "2 month"),
            score_ratio=0.5,
        ),
    )


DEFAULT_NOTICE_PERIOD_RULES = NoticePeriodScoringRules()


# ---------------------------------------------------------------------------
# Work mode (onsite / hybrid / remote)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class WorkModeScoringRules:
    remote_keywords: Tuple[str, ...] = ("remote",)
    hybrid_keywords: Tuple[str, ...] = ("hybrid",)
    remote_job_types: FrozenSet[str] = frozenset({"remote"})
    hybrid_remote_pref_only_score_ratio: float = 0.5
    onsite_remote_pref_no_location_score_ratio: float = 0.0
    onsite_remote_pref_mismatch_score_ratio: float = 0.3


DEFAULT_WORK_MODE_RULES = WorkModeScoringRules()


# ---------------------------------------------------------------------------
# Employment type (permanent vs contract)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class EmploymentTypeScoringRules:
    full_score_types: FrozenSet[str] = frozenset({"full_time", "full-time"})
    reduced_score_types: FrozenSet[str] = frozenset({"contract", "part_time", "part-time"})
    reduced_score_ratio: float = 0.6
    default_score_ratio: float = 0.8


DEFAULT_EMPLOYMENT_TYPE_RULES = EmploymentTypeScoringRules()


# ---------------------------------------------------------------------------
# Profile completeness (candidate-level, separate rubric)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ProfileCriterionDefinition:
    key: str
    weight: int
    presence_check: str


DEFAULT_PROFILE_CRITERIA: Tuple[ProfileCriterionDefinition, ...] = (
    ProfileCriterionDefinition("skills", 30, "skills_nonempty"),
    ProfileCriterionDefinition("experience", 20, "experience_set"),
    ProfileCriterionDefinition("compensation", 20, "compensation_set"),
    ProfileCriterionDefinition("location", 10, "location_set"),
    ProfileCriterionDefinition("notice_period", 10, "notice_period_set"),
    ProfileCriterionDefinition("contact", 10, "contact_set"),
)


# ---------------------------------------------------------------------------
# Aggregated config objects (single entry point for scoring engine)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class JobMatchScoringConfig:
    criteria: Tuple[CriterionDefinition, ...] = DEFAULT_JOB_MATCH_CRITERIA
    mandatory_policy: MandatorySkillPolicy = DEFAULT_MANDATORY_POLICY
    skills: SkillsScoringRules = DEFAULT_SKILLS_RULES
    experience: ExperienceScoringRules = DEFAULT_EXPERIENCE_RULES
    salary: SalaryScoringRules = DEFAULT_SALARY_RULES
    location: LocationScoringRules = DEFAULT_LOCATION_RULES
    notice_period: NoticePeriodScoringRules = DEFAULT_NOTICE_PERIOD_RULES
    work_mode: WorkModeScoringRules = DEFAULT_WORK_MODE_RULES
    employment_type: EmploymentTypeScoringRules = DEFAULT_EMPLOYMENT_TYPE_RULES


@dataclass(frozen=True)
class ProfileScoringConfig:
    criteria: Tuple[ProfileCriterionDefinition, ...] = DEFAULT_PROFILE_CRITERIA


DEFAULT_JOB_MATCH_CONFIG = JobMatchScoringConfig()
DEFAULT_PROFILE_CONFIG = ProfileScoringConfig()


def criteria_weight_map(
    criteria: Tuple[CriterionDefinition, ...] = DEFAULT_JOB_MATCH_CRITERIA,
) -> dict[str, int]:
    return {c.key: c.weight for c in criteria if c.enabled}


def validate_criteria_total(
    criteria: Tuple[CriterionDefinition, ...] = DEFAULT_JOB_MATCH_CRITERIA,
    *,
    expected_total: int = JOB_MATCH_TOTAL_POINTS,
) -> None:
    total = sum(c.weight for c in criteria if c.enabled)
    if total != expected_total:
        raise ValueError(f"ATS criteria weights must sum to {expected_total}, got {total}")


def validate_profile_criteria_total(
    criteria: Tuple[ProfileCriterionDefinition, ...] = DEFAULT_PROFILE_CRITERIA,
    *,
    expected_total: int = PROFILE_TOTAL_POINTS,
) -> None:
    total = sum(c.weight for c in criteria)
    if total != expected_total:
        raise ValueError(f"Profile criteria weights must sum to {expected_total}, got {total}")


# ---------------------------------------------------------------------------
# Job update → ATS refresh (fields that affect job-match scoring)
# ---------------------------------------------------------------------------

# Single source of truth for change detection in ats/refresh.py.
# Maps to JobDescription model fields read by scoring.py.
JOB_ATS_REFRESH_FIELDS: Tuple[str, ...] = (
    "mandatory_skills",
    "optional_skills",
    "key_responsibilities",
    "client_job_designation",
    "experience_min",
    "experience_max",
    "salary_min",
    "salary_max",
    "salary_currency",
    "job_location",
    "job_type",
)


validate_criteria_total()
validate_profile_criteria_total()
