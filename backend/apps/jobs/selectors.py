"""
Job Selectors
=============
Read/query helpers for JobDescription.
"""

from typing import Optional

from django.db.models import Q, QuerySet

from apps.companies import selectors as company_selectors
from apps.jobs.models import JobDescription


def get_job_queryset_for_user(
    *,
    user,
    company_id: Optional[str] = None,
    lead_id: Optional[str] = None,
    job_type: Optional[str] = None,
    job_location: Optional[str] = None,
    status: Optional[str] = None,
) -> QuerySet[JobDescription]:
    """Return jobs visible to the user with optional filters."""
    base = JobDescription.objects.select_related("lead", "lead__owner").order_by("-created_at")
    if user.is_superuser or user.is_staff:
        qs = base
    elif company_id:
        member_user_ids = company_selectors.get_active_member_user_ids(company_id=company_id)
        if member_user_ids:
            qs = base.filter(Q(lead__owner=user) | Q(lead__owner_id__in=member_user_ids))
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
