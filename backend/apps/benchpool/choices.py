"""
Bench Pool reuses candidate taxonomy enums without coupling database tables.

Pipeline status, source, and bulk-import state share the same string values as
the main Candidates module for future interoperability.
"""

from apps.candidates.choices import BulkImportState, CandidateSource, CandidateStatus

__all__ = [
    "BulkImportState",
    "CandidateSource",
    "CandidateStatus",
]
