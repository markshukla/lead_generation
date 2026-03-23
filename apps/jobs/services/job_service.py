"""
Job Service
===========
Business logic for JobDescription CRUD and retrieval.
"""

from typing import Optional

from django.db import transaction

from apps.candidates import selectors as candidate_selectors
from apps.jobs import selectors as job_selectors
from apps.jobs.models import JobDescription
from core.utils import update_instance

def get_job_stats(user, company_id: Optional[str] = None) -> dict:
    """Return aggregate counts for the Jobs Management dashboard."""
    qs = job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
    companies_count = qs.values("lead").distinct().count()
    total_jobs = qs.count()
    candidates_qs = candidate_selectors.get_candidate_queryset(user=user)
    total_applicants = candidates_qs.count()
    return {
        "companies": companies_count,
        "open_positions": total_jobs,
        "total_applicants": total_applicants,
        "total_jobs": total_jobs,
    }


@transaction.atomic
def create_job(validated_data: dict) -> JobDescription:
    return JobDescription.objects.create(**validated_data)


@transaction.atomic
def update_job(instance: JobDescription, validated_data: dict) -> JobDescription:
    return update_instance(instance, validated_data)
