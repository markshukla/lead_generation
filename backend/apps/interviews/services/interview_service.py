"""
Interview Services
==================
Write/business logic for screening QnA.
"""

from typing import Optional

from django.db import IntegrityError, transaction
from rest_framework.exceptions import ValidationError

from apps.candidates.services.candidate_status_pipeline import apply_candidate_status_from_interview_qna
from apps.interviews import selectors
from apps.interviews.models import InterviewQnA
from core.utils import update_instance


def _company_id_from_request(request) -> Optional[str]:
    return request.headers.get("X-Company-Id") if request else None


def _validate_qna_scope(*, user, company_id: Optional[str], data: dict, instance: InterviewQnA | None = None) -> dict:
    """Ensure candidate/job/lead are visible and lead matches job."""
    candidate = data.get("candidate") or (instance.candidate if instance else None)
    job = data.get("job") or (instance.job if instance else None)
    lead = data.get("lead") or (instance.lead if instance else None)

    if not candidate:
        raise ValidationError({"candidate": "Candidate is required."})
    if not job:
        raise ValidationError({"job": "Job is required."})

    visible_job = selectors.get_visible_job_or_404(
        user=user,
        job_id=job.pk,
        company_id=company_id,
    )
    if visible_job.pk != job.pk:
        raise ValidationError({"job": "Job is not accessible."})

    if not selectors.get_visible_candidate_queryset(user=user, company_id=company_id).filter(pk=candidate.pk).exists():
        raise ValidationError({"candidate": "Candidate is not accessible."})

    if lead is not None and lead.pk != visible_job.lead_id:
        raise ValidationError({"lead": "Client must match the selected job."})

    data["lead"] = visible_job.lead
    return data


@transaction.atomic
def create_interview_qna(*, validated_data: dict, user, company_id: Optional[str] = None) -> InterviewQnA:
    payload = _validate_qna_scope(user=user, company_id=company_id, data=dict(validated_data))
    try:
        instance = InterviewQnA.objects.create(**payload)
    except IntegrityError as exc:
        raise ValidationError(
            {
                "interview_round": (
                    "An interview QnA already exists for this candidate, job, and round."
                )
            }
        ) from exc
    apply_candidate_status_from_interview_qna(instance)
    if instance.job_id:
        from apps.jobs.services.job_activity import touch_job_last_activity

        touch_job_last_activity(instance.job_id)
    return instance


@transaction.atomic
def update_interview_qna(
    *,
    instance: InterviewQnA,
    validated_data: dict,
    user,
    company_id: Optional[str] = None,
) -> InterviewQnA:
    payload = _validate_qna_scope(
        user=user,
        company_id=company_id,
        data=dict(validated_data),
        instance=instance,
    )
    qna_changed = any(
        getattr(instance, field, None) != value
        for field, value in payload.items()
        if hasattr(instance, field)
    )
    try:
        updated = update_instance(instance, payload)
    except IntegrityError as exc:
        raise ValidationError(
            {
                "interview_round": (
                    "An interview QnA already exists for this candidate, job, and round."
                )
            }
        ) from exc
    apply_candidate_status_from_interview_qna(updated)
    if qna_changed and updated.job_id:
        from apps.jobs.services.job_activity import touch_job_last_activity

        touch_job_last_activity(updated.job_id)
    return updated


@transaction.atomic
def delete_interview_qna(instance: InterviewQnA) -> None:
    instance.delete()


def _interview_detail(qna: InterviewQnA) -> dict:
    return {
        "id": qna.pk,
        "interview_round": qna.interview_round,
        "interview_status": qna.interview_status,
        "interviewer_name": qna.interviewer_name,
        "candidate_answer": qna.candidate_answer or [],
        "created_at": qna.created_at.isoformat() if qna.created_at else None,
        "updated_at": qna.updated_at.isoformat() if qna.updated_at else None,
    }


def build_screening_overview(*, user, company_id: Optional[str], job_id: int) -> dict:
    """
    Return combined candidate + InterviewQnA rows for a job.

    This powers the Jobs QnA modal while keeping the interview domain in this app.
    """
    job = selectors.get_visible_job_or_404(user=user, job_id=job_id, company_id=company_id)
    candidates = list(
        selectors.get_best_match_candidates_for_job(
            user=user,
            job=job,
            company_id=company_id,
        )
    )
    candidate_ids = [c.pk for c in candidates]

    # Every saved round per candidate, newest first (one InterviewQnA per candidate/job/round).
    qnas_by_candidate: dict[int, list[InterviewQnA]] = {}
    if candidate_ids:
        qnas = (
            selectors.get_interview_qna_queryset(user=user, company_id=company_id, job_id=str(job.pk))
            .filter(candidate_id__in=candidate_ids)
        )
        for qna in qnas:
            qnas_by_candidate.setdefault(qna.candidate_id, []).append(qna)

    rows = []
    for candidate in candidates:
        candidate_qnas = qnas_by_candidate.get(candidate.pk, [])
        # The newest round keeps backing the single-round fields for existing callers.
        qna = candidate_qnas[0] if candidate_qnas else None
        rows.append(
            {
                "candidate_id": candidate.pk,
                "candidate_name": candidate.full_name,
                "candidate_email": candidate.primary_email,
                "candidate_phone": str(candidate.phone) if candidate.phone else None,
                "candidate_status": candidate.status,
                "candidate_updated_at": candidate.updated_at.isoformat() if candidate.updated_at else None,
                "current_title": candidate.current_title,
                "years_of_experience": candidate.years_of_experience,
                "expected_ctc": candidate.expected_ctc,
                "expected_salary": candidate.expected_ctc,
                "expected_joining": candidate.expected_joining.isoformat() if candidate.expected_joining else None,
                "expected_joining_date": candidate.expected_joining.isoformat() if candidate.expected_joining else None,
                "current_ctc": candidate.current_ctc,
                "notice_period": candidate.notice_period,
                "current_designation": candidate.current_designation,
                "current_location": candidate.current_location,
                "candidate_answer": qna.candidate_answer if qna else [],
                "interview_detail": _interview_detail(qna) if qna else None,
                "questions": qna.candidate_answer if qna else [],
                "interviews": [_interview_detail(item) for item in candidate_qnas],
            }
        )

    return {"job_id": job.pk, "lead_id": job.lead_id, "rows": rows}
