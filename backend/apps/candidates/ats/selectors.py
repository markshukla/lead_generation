"""
Read/query helpers for ATS data attached to candidate querysets.
"""

from __future__ import annotations

from django.db.models import OuterRef, QuerySet, Subquery

from apps.candidates.choices import CandidateJobStage
from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation


def annotate_job_ats_for_queryset(qs: QuerySet[Candidate], *, job_id: int) -> QuerySet[Candidate]:
    """Attach per-job ATS score/feedback from the active candidate-job link row."""
    link_qs = CandidateJobCorelation.objects.filter(
        candidate_id=OuterRef("pk"),
        job_description_id=job_id,
        is_active=True,
    ).exclude(stage=CandidateJobStage.WITHDRAWN)
    return qs.annotate(
        job_ats_score=Subquery(link_qs.values("ats_score")[:1]),
        job_ats_feedback=Subquery(link_qs.values("ats_feedback")[:1]),
    )
