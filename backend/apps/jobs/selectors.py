"""
Job Selectors
=============
Read/query helpers for JobDescription.
"""

from typing import Optional

from django.db.models import Q, QuerySet

from apps.companies import selectors as company_selectors
from apps.jobs.api_descriptions import SEARCH_FIELDS
from apps.jobs.models import JobDescription
from apps.leads.models import Lead
from core.filters.filter_options import dedupe_filter_options

# Large JSON columns not used on the Jobs list table — defer for faster reads.
JOB_LIST_DEFERRED_FIELDS = ("activity_timeline", "next_actions")

ARCHIVE_QUERY_SHOW_ARCHIVED = "show_archived"
ARCHIVE_QUERY_ARCHIVED_ONLY = "archived_only"
DELETE_QUERY_DELETED_ONLY = "deleted_only"

_TRUTHY_QUERY_VALUES = frozenset({"1", "true", "yes", "on"})


def parse_truthy_query_param(value: str | None) -> bool:
    """Interpret common boolean query-string values."""
    if value is None:
        return False
    return str(value).strip().lower() in _TRUTHY_QUERY_VALUES


def parse_job_archive_query_params(
    *,
    show_archived: str | None = None,
    archived_only: str | None = None,
) -> tuple[bool, bool]:
    """
    Parse list-archive query params.

    ``archived_only`` takes precedence when both flags are set.
    """
    only_archived = parse_truthy_query_param(archived_only)
    include_archived = parse_truthy_query_param(show_archived)
    return include_archived, only_archived


def apply_job_archive_filter(
    qs: QuerySet[JobDescription],
    *,
    show_archived: bool = False,
    archived_only: bool = False,
) -> QuerySet[JobDescription]:
    """
    Apply archive visibility to a job queryset.

    Default: active (non-archived) jobs only.
    """
    if archived_only:
        return qs.filter(is_archived=True)
    if show_archived:
        return qs
    return qs.filter(is_archived=False)


def job_qs_active_for_user(
    *,
    user,
    company_id: Optional[str] = None,
    **filters,
) -> QuerySet[JobDescription]:
    """Authorized jobs excluding archived rows (dashboards, counts, matchers)."""
    return apply_job_archive_filter(
        get_job_queryset_for_user(user=user, company_id=company_id, **filters),
        show_archived=False,
        archived_only=False,
    )


def job_qs_linkable_for_user(
    *,
    user,
    company_id: Optional[str] = None,
) -> QuerySet[JobDescription]:
    """Open, non-archived job postings eligible for manual candidate linking."""
    return job_qs_active_for_user(
        user=user,
        company_id=company_id,
        status="open",
    )


def job_posting_is_linkable(job: JobDescription) -> bool:
    """True when a posting may receive new manual candidate links."""
    return not bool(getattr(job, "is_archived", False)) and getattr(job, "status", None) == "open"


def parse_job_delete_query_params(*, deleted_only: str | None = None) -> bool:
    """Parse list query param for soft-deleted jobs recycle-bin view."""
    return parse_truthy_query_param(deleted_only)


def _apply_job_auth_scope(
    *,
    user,
    company_id: Optional[str],
    base: QuerySet[JobDescription],
) -> QuerySet[JobDescription]:
    """Shared authorization filter for active and soft-deleted job querysets."""
    from apps.companies.data_scope import apply_phase1_business_scope, uses_internal_role_data_scope

    if user.is_superuser:
        return base

    from apps.companies.client_scope import apply_job_client_scope, user_requires_client_scope

    if user_requires_client_scope(user):
        return apply_job_client_scope(base, user=user)

    if uses_internal_role_data_scope(user):
        scoped = apply_phase1_business_scope(base, user=user)
    elif company_id:
        membership = company_selectors.get_active_membership(
            user=user,
            company_id=str(company_id),
        )
        if membership:
            member_user_ids = company_selectors.get_active_member_user_ids(company_id=company_id)
            if member_user_ids:
                scoped = base.filter(Q(lead__owner=user) | Q(lead__owner_id__in=member_user_ids))
            else:
                scoped = base.filter(lead__owner=user)
        else:
            scoped = base.filter(lead__owner=user)
    else:
        scoped = base.filter(lead__owner=user)

    return scoped


def get_deleted_job_queryset_for_user(
    *,
    user,
    company_id: Optional[str] = None,
    lead_id: Optional[str] = None,
    job_type: Optional[str] = None,
    job_location: Optional[str] = None,
    status: Optional[str] = None,
    owner_id: Optional[str] = None,
) -> QuerySet[JobDescription]:
    """Authorized soft-deleted jobs (recycle bin / restore)."""
    base = (
        JobDescription.all_objects.filter(is_active=False)
        .select_related("lead", "lead__owner", "owner", "archived_by", "deleted_by")
        .order_by("-deleted_at", "-created_at")
    )
    qs = _apply_job_auth_scope(user=user, company_id=company_id, base=base)

    if lead_id:
        qs = qs.filter(lead_id=lead_id)
    if job_type:
        qs = qs.filter(job_type=job_type)
    if job_location:
        qs = qs.filter(job_location__icontains=job_location)
    if status:
        qs = qs.filter(status=status)
    if owner_id:
        qs = qs.filter(owner_id=owner_id)
    return qs


def get_job_queryset_including_deleted_for_user(
    *,
    user,
    company_id: Optional[str] = None,
) -> QuerySet[JobDescription]:
    """Authorized active + soft-deleted jobs (detail streams such as jd-file on deleted rows)."""
    base = (
        JobDescription.all_objects.select_related(
            "lead", "lead__owner", "owner", "archived_by", "deleted_by"
        )
        .order_by("-created_at")
    )
    return _apply_job_auth_scope(user=user, company_id=company_id, base=base)


def job_qs_same_client_company(*, lead: Lead) -> QuerySet[JobDescription]:
    """
    Jobs that share the same client-company identity as this lead.

    Used to keep client requisition numbers unique per hiring company (ATS-style),
    even when the account has multiple contacts (leads) under the same org.
    """
    domain = (lead.company_domain or "").strip()
    if domain:
        return JobDescription.objects.filter(lead__company_domain__iexact=domain)
    name = (lead.company_name or "").strip()
    if name:
        return JobDescription.objects.filter(lead__company_name__iexact=name)
    return JobDescription.objects.filter(lead_id=lead.id)


def get_job_queryset_for_user(
    *,
    user,
    company_id: Optional[str] = None,
    lead_id: Optional[str] = None,
    job_type: Optional[str] = None,
    job_location: Optional[str] = None,
    status: Optional[str] = None,
    owner_id: Optional[str] = None,
    show_archived: Optional[bool] = None,
    archived_only: Optional[bool] = None,
) -> QuerySet[JobDescription]:
    """
    Return jobs visible to the user with optional filters.

    Archive filtering is applied only when ``show_archived`` or ``archived_only`` is
    explicitly provided (list endpoints). Detail/archive actions omit both to include
    archived rows in the authorized scope.
    """
    base = (
        JobDescription.objects.select_related("lead", "lead__owner", "owner", "archived_by")
        .order_by("-created_at")
    )
    qs = _apply_job_auth_scope(user=user, company_id=company_id, base=base)

    if lead_id:
        qs = qs.filter(lead_id=lead_id)
    if job_type:
        qs = qs.filter(job_type=job_type)
    if job_location:
        qs = qs.filter(job_location__icontains=job_location)
    if status:
        qs = qs.filter(status=status)
    if owner_id:
        qs = qs.filter(owner_id=owner_id)

    if show_archived is not None or archived_only is not None:
        return apply_job_archive_filter(
            qs,
            show_archived=bool(show_archived),
            archived_only=bool(archived_only),
        )
    return qs


def _apply_job_search_filter(qs: QuerySet[JobDescription], search: Optional[str]) -> QuerySet[JobDescription]:
    term = (search or "").strip()
    if not term:
        return qs
    query = Q()
    for field in SEARCH_FIELDS:
        query |= Q(**{f"{field}__icontains": term})
    return qs.filter(query)


def get_job_location_filter_options(
    *,
    user,
    company_id: Optional[str] = None,
    lead_id: Optional[str] = None,
    job_type: Optional[str] = None,
    status: Optional[str] = None,
    owner_id: Optional[str] = None,
    show_archived: Optional[bool] = None,
    archived_only: Optional[bool] = None,
    deleted_only: bool = False,
    search: Optional[str] = None,
) -> list[str]:
    """
    Distinct job_location values for the location filter dropdown.

    Uses the same list scope as GET /jobs/job-descriptions/ but excludes job_location
    filtering and paginates over the full queryset.
    """
    if deleted_only:
        qs = get_deleted_job_queryset_for_user(
            user=user,
            company_id=company_id,
            lead_id=lead_id,
            job_type=job_type,
            status=status,
            owner_id=owner_id,
        )
    else:
        qs = get_job_queryset_for_user(
            user=user,
            company_id=company_id,
            lead_id=lead_id,
            job_type=job_type,
            status=status,
            owner_id=owner_id,
            show_archived=show_archived,
            archived_only=archived_only,
        )

    qs = _apply_job_search_filter(qs, search)
    raw_values = (
        qs.exclude(job_location__isnull=True)
        .exclude(job_location="")
        .values_list("job_location", flat=True)
    )
    return dedupe_filter_options(raw_values)
