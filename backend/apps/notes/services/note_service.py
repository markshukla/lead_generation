"""
Note Service
============
Write helpers for Note.
"""

from __future__ import annotations

from typing import Optional

from django.db import transaction

from apps.notes.models import Note
from apps.notes.services.note_activity import touch_pipeline_job_activity, validate_shortlist_pipeline_job
from core.utils import update_instance


@transaction.atomic
def create_note(
    validated_data: dict,
    user,
    *,
    company_id: Optional[str] = None,
    pipeline_job_id: Optional[int] = None,
) -> Note:
    validated_data = dict(validated_data)
    candidate = validated_data.get("candidate")
    touch_job = False
    job_id: Optional[int] = None
    if pipeline_job_id is not None and candidate is not None:
        job_id = validate_shortlist_pipeline_job(
            candidate_id=candidate.pk,
            pipeline_job_id=int(pipeline_job_id),
            user=user,
            company_id=company_id,
        )
        touch_job = True

    validated_data["user"] = user
    instance = Note.objects.create(**validated_data)

    if touch_job and job_id is not None:
        touch_pipeline_job_activity(
            pipeline_job_id=job_id,
            user=user,
            company_id=company_id,
        )
    return instance


@transaction.atomic
def update_note(
    instance: Note,
    validated_data: dict,
    *,
    user=None,
    company_id: Optional[str] = None,
    pipeline_job_id: Optional[int] = None,
) -> Note:
    prior_text = (instance.note or "").strip()
    proposed = validated_data.get("note", instance.note)
    new_text = (str(proposed) if proposed is not None else "").strip()
    text_changed = new_text != prior_text

    job_id: Optional[int] = None
    if (
        pipeline_job_id is not None
        and instance.candidate_id
        and user is not None
        and text_changed
    ):
        job_id = validate_shortlist_pipeline_job(
            candidate_id=instance.candidate_id,
            pipeline_job_id=int(pipeline_job_id),
            user=user,
            company_id=company_id,
        )

    updated = update_instance(instance, validated_data)

    if job_id is not None:
        touch_pipeline_job_activity(
            pipeline_job_id=job_id,
            user=user,
            company_id=company_id,
        )
    return updated


@transaction.atomic
def delete_note(instance: Note) -> None:
    instance.delete()