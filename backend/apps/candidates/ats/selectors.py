"""
Read/query helpers for ATS data attached to candidate querysets.
"""

from __future__ import annotations

from django.db.models import OuterRef, QuerySet, Subquery

from apps.candidates.choices import CandidateJobStage
from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation


def annotate_job_ats_for_queryset(qs: QuerySet[Candidate], *, job_id: int) -> QuerySet[Candidate]:
    """Attach per-job ATS score/feedback and coordinator from the active link row."""
    from django.contrib.auth import get_user_model

    User = get_user_model()
    link_qs = CandidateJobCorelation.objects.filter(
        candidate_id=OuterRef("pk"),
        job_description_id=job_id,
        is_active=True,
    ).exclude(stage=CandidateJobStage.WITHDRAWN)
    qs = qs.annotate(
        job_ats_score=Subquery(link_qs.values("ats_score")[:1]),
        job_ats_feedback=Subquery(link_qs.values("ats_feedback")[:1]),
        job_link_coordinator_id=Subquery(link_qs.values("candidate_coordinator_id")[:1]),
    )
    return qs.annotate(
        job_link_coordinator_email=Subquery(
            User.objects.filter(pk=OuterRef("job_link_coordinator_id")).values("email")[:1]
        ),
        job_link_coordinator_first_name=Subquery(
            User.objects.filter(pk=OuterRef("job_link_coordinator_id")).values("first_name")[:1]
        ),
        job_link_coordinator_last_name=Subquery(
            User.objects.filter(pk=OuterRef("job_link_coordinator_id")).values("last_name")[:1]
        ),
    )
