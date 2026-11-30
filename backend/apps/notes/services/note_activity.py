"""
Job activity for candidate-targeted notes opened from a job shortlist context.
"""

from __future__ import annotations

from typing import Optional

from rest_framework import serializers

from apps.candidates.choices import CandidateJobStage
from apps.candidates.models import CandidateJobCorelation


def validate_shortlist_pipeline_job(
    *,
    candidate_id: int,
    pipeline_job_id: int,
    user,
    company_id: Optional[str] = None,
) -> int:
    """
    Ensure the user can see the job and the candidate has an active non-withdrawn link.
    Returns the validated job id for activity touch.
    """
    from apps.jobs import selectors as job_selectors

    visible = (
        job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
        .filter(pk=pipeline_job_id)
        .exists()
    )
    if not visible:
        raise serializers.ValidationError(
            {"pipeline_job_id": ["You do not have access to this job."]}
        )

    linked = CandidateJobCorelation.objects.filter(
        candidate_id=candidate_id,
        job_description_id=pipeline_job_id,
        is_active=True,
    ).exclude(stage=CandidateJobStage.WITHDRAWN).exists()
    if not linked:
        raise serializers.ValidationError(
            {
                "pipeline_job_id": [
                    "Candidate is not in this job's shortlist pool.",
                ]
            }
        )
    return int(pipeline_job_id)


def touch_pipeline_job_activity(
    *,
    pipeline_job_id: int,
    user,
    company_id: Optional[str] = None,
) -> None:
    from apps.jobs.services.job_activity import touch_job_last_activity_for_user

    touch_job_last_activity_for_user(
        pipeline_job_id,
        user=user,
        company_id=company_id,
    )