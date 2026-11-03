"""
Company-grouped jobs list (pagination by company, full job rows per company).
"""

from __future__ import annotations

from collections import defaultdict
from typing import Any

from django.db.models import (
    Case,
    CharField,
    F,
    Max,
    Q,
    QuerySet,
    Value,
    When,
)
from django.db.models.functions import Cast, Coalesce, Concat, Lower, Trim

from apps.jobs.models import JobDescription
from apps.jobs.selectors import JOB_LIST_DEFERRED_FIELDS


def annotate_company_group_key(queryset: QuerySet[JobDescription]) -> QuerySet[JobDescription]:
    trimmed_name = Trim(Coalesce(F("lead__company_name"), Value("")))
    return queryset.annotate(_trimmed_company_name=trimmed_name).annotate(
        _group_key=Case(
            When(~Q(_trimmed_company_name=""), then=F("_trimmed_company_name")),
            When(lead_id__isnull=False, then=Concat(Value("Company "), Cast(F("lead_id"), CharField()))),
            default=Concat(Value("Company "), Cast(F("pk"), CharField())),
            output_field=CharField(),
        )
    )


def _sort_jobs_for_group(jobs: list[JobDescription]) -> list[JobDescription]:
    return sorted(
        jobs,
        key=lambda j: (
            -(j.last_activity_at.timestamp() if j.last_activity_at else 0.0),
            j.pk,
        ),
    )


def paginate_company_grouped_jobs(
    *,
    queryset: QuerySet[JobDescription],
    page: int,
    page_size: int,
) -> tuple[int, list[dict[str, Any]]]:
    page = max(1, page)
    page_size = max(1, page_size)
    start = (page - 1) * page_size

    keyed = annotate_company_group_key(queryset)

    company_agg = (
        keyed.values("_group_key")
        .annotate(max_activity=Max("last_activity_at"))
        .order_by(
            F("max_activity").desc(nulls_last=True),
            Lower("_group_key"),
        )
    )

    total_companies = company_agg.count()
    if total_companies == 0 or start >= total_companies:
        return total_companies, []

    page_rows = list(company_agg[start : start + page_size])
    page_keys = [row["_group_key"] for row in page_rows]
    max_activity_by_key = {row["_group_key"]: row["max_activity"] for row in page_rows}

    page_jobs = list(
        keyed.filter(_group_key__in=page_keys)
        .defer(*JOB_LIST_DEFERRED_FIELDS)
        .select_related("lead", "owner", "archived_by")
    )

    jobs_by_key: dict[str, list[JobDescription]] = defaultdict(list)
    for job in page_jobs:
        jobs_by_key[job._group_key].append(job)

    results: list[dict[str, Any]] = []
    for key in page_keys:
        jobs = _sort_jobs_for_group(jobs_by_key.get(key, []))
        results.append(
            {
                "company_name": key,
                "job_count": len(jobs),
                "last_activity_at": max_activity_by_key.get(key),
                "jobs": jobs,
            }
        )

    return total_companies, results
