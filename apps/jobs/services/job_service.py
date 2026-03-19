"""
Job Service
===========
Business logic for JobDescription CRUD and retrieval.
"""

from typing import Optional

from django.db import transaction
from django.db.models import Q, QuerySet

from apps.jobs.models import JobDescription
from apps.candidates import services as candidate_services
from apps.companies.models import CompanyMember
from core.utils import update_instance


def get_job_queryset_for_user(
    user,
    company_id: Optional[str] = None,
    lead_id: Optional[str] = None,
    job_type: Optional[str] = None,
    job_location: Optional[str] = None,
    status: Optional[str] = None,
) -> QuerySet[JobDescription]:
    """
    Return jobs visible to the user.

    - Superusers / staff see all jobs.
    - Regular users see own jobs; when company_id present, also jobs from company members.
    """
    base = (
        JobDescription.objects
        .select_related("lead", "lead__owner")
        .order_by("-created_at")
    )
    if user.is_superuser or user.is_staff:
        qs = base
    else:
        if company_id:
            member_user_ids = list(
                CompanyMember.objects.filter(
                    company_id=company_id,
                    is_active=True,
                ).values_list("user_id", flat=True)
            )
            if member_user_ids:
                qs = base.filter(
                    Q(lead__owner=user) | Q(lead__owner_id__in=member_user_ids)
                )
            else:
                qs = base.filter(lead__owner=user)
        else:
            qs = base.filter(lead__owner=user)
    if lead_id:
        qs = qs.filter(lead_id=lead_id)
    if job_type:
        qs = qs.filter(job_type=job_type)
    if job_location:
        qs = qs.filter(job_location__icontains=job_location)
    if status:
        qs = qs.filter(status=status)
    return qs


def get_job_stats(user, company_id: Optional[str] = None) -> dict:
    """Return aggregate counts for the Jobs Management dashboard."""
    qs = get_job_queryset_for_user(user, company_id=company_id)
    companies_count = qs.values("lead").distinct().count()
    total_jobs = qs.count()
    candidates_qs = candidate_services.get_candidate_queryset(user=user)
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
