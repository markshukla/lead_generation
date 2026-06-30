"""
Shared ATS constants (non-configurable identifiers and formatting).
"""

from __future__ import annotations

# Scoring schema versions persisted in JSON payloads.
ATS_PROFILE_VERSION = "v1"
ATS_JOB_MATCH_VERSION = "v2"

# Job-match rubric scale.
JOB_MATCH_TOTAL_POINTS = 100
PROFILE_TOTAL_POINTS = 100

# Numeric formatting.
SCORE_DECIMAL_PLACES = "0.01"
MATCH_RATIO_DECIMALS = 4

# Feedback labels for profile completeness.
PROFILE_PRESENT_SUFFIX = "(Present)"
PROFILE_MISSING_SUFFIX = "(Missing)"
