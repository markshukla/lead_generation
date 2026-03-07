"""
Job Service
===========
Business logic for JobDescription CRUD.
"""

from django.db import transaction

from apps.jobs.models import JobDescription


def get_job_queryset(lead_id: int = None):
    """Return the base queryset, optionally filtered by lead."""
    qs = JobDescription.objects.select_related("lead")
    if lead_id:
        qs = qs.filter(lead_id=lead_id)
    return qs.order_by("-created_at")


@transaction.atomic
def create_job(validated_data: dict) -> JobDescription:
    return JobDescription.objects.create(**validated_data)


@transaction.atomic
def update_job(instance: JobDescription, validated_data: dict) -> JobDescription:
    for field, value in validated_data.items():
        setattr(instance, field, value)
    instance.save()
    return instance
