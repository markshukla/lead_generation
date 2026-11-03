"""
Candidate Selectors
===================
Read/query helpers for Candidate.

List filtering is applied dynamically from query params so only active filters
touch the database. Autosuggest uses lightweight queries separate from the
annotated list queryset.
"""

from __future__ import annotations

import re
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Any

from django.conf import settings
from django.contrib.postgres.search import TrigramSimilarity
from django.db import connection
from django.db.models import Count, Exists, OuterRef, Q, QuerySet, Subquery, Case, When, Value, IntegerField, Prefetch
from django.db.models.functions import Coalesce, Lower, Trim
from django.utils.dateparse import parse_date

from apps.companies import selectors as company_selectors
from apps.candidates.choices import CandidateJobLinkSource, CandidateJobStage, CandidateStatus
from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.event_calendar.models import CalendarEvent

# Re-export for views that import from apps.candidates.selectors
from apps.candidates.ats.selectors import annotate_job_ats_for_queryset  # noqa: F401


def apply_candidate_company_scope(
    qs: QuerySet[Candidate],
    *,
    user,
    company_id: str | None = None,
) -> QuerySet[Candidate]:
    """Restrict candidates to rows belonging to the authorized company scope."""
    from apps.companies.data_scope import apply_phase1_business_scope, uses_internal_role_data_scope

    if not user or getattr(user, "is_superuser", False):
        return qs

    from apps.companies.client_scope import apply_candidate_client_scope, user_requires_client_scope

    if user_requires_client_scope(user):
        return apply_candidate_client_scope(qs, user=user)

    if uses_internal_role_data_scope(user):
        qs = apply_phase1_business_scope(qs, user=user)
    elif not company_id:
        qs = qs
    else:

        membership = company_selectors.get_active_membership(user=user, company_id=str(company_id))
        if membership is None:
            qs = qs.none()
        else:
            member_user_ids = company_selectors.get_active_member_user_ids(company_id=str(company_id))
            if not member_user_ids:
                qs = qs.none()
            else:
                linked_for_company = CandidateJobCorelation.objects.filter(
                    candidate_id=OuterRef("pk"),
                ).filter(
                    Q(job_description__lead__owner_id__in=member_user_ids)
                    | Q(candidate_coordinator_id__in=member_user_ids)
                )
                qs = qs.filter(
                    Q(user_id__in=member_user_ids) | Exists(linked_for_company)
                )

    return qs


def apply_user_visibility(
    qs: QuerySet[Candidate],
    user,
    *,
    company_id: str | None = None,
) -> QuerySet[Candidate]:
    """Restrict queryset to candidates visible to the authenticated user."""
    from apps.companies.data_scope import uses_internal_role_data_scope

    if user and not getattr(user, "is_superuser", False):
        qs = apply_candidate_company_scope(qs, user=user, company_id=company_id)
        if company_id or uses_internal_role_data_scope(user):
            return qs
        return qs.filter(Q(user=user) | Q(user__isnull=True))
    return qs


def get_candidate_list_queryset(*, user=None, company_id: str | None = None) -> QuerySet[Candidate]:
    """
    Annotated queryset for table rows (interview counts, next interview).
    Used for list, export, and other bulk reads that need these fields.
    """
    next_event_start = (
        CalendarEvent.objects.filter(candidate_id=OuterRef("pk"))
        .order_by("start_at")
        .values("start_at")[:1]
    )
    event_count_subq = (
        CalendarEvent.objects.filter(candidate_id=OuterRef("pk"))
        .values("candidate_id")
        .annotate(_cnt=Count("id"))
        .values("_cnt")[:1]
    )
    qs = (
        Candidate.objects.select_related("user")
        .defer("resume_raw_text", "resume_ai_recovery_text")
        .annotate(
            calendar_events_count=Coalesce(
                Subquery(event_count_subq, output_field=IntegerField()),
                Value(0),
            ),
            next_interview_start_at=Subquery(next_event_start),
        )
    )
    qs = apply_user_visibility(qs, user, company_id=company_id)
    return qs.order_by("-created_at")


def _base_linked_job_correlation_queryset():
    return (
        CandidateJobCorelation.objects.filter(
            is_active=True,
            source__in=(
                CandidateJobLinkSource.MANUAL,
                CandidateJobLinkSource.IMPORT,
            ),
        )
        .exclude(stage=CandidateJobStage.WITHDRAWN)
        .select_related("job_description", "job_description__lead", "candidate_coordinator")
        .order_by("job_description_id")
    )


def linked_job_correlations_queryset_for_user(*, user):
    """Job links visible on candidate detail — scoped for external client users."""
    from apps.companies.client_scope import filter_job_correlations_for_client_scope

    return filter_job_correlations_for_client_scope(_base_linked_job_correlation_queryset(), user=user)


def get_candidate_detail_queryset(*, user=None, company_id: str | None = None) -> QuerySet[Candidate]:
    """Retrieve queryset with linked-job prefetch to avoid detail-time extra queries."""
    link_prefetch = Prefetch(
        "job_description_links",
        queryset=linked_job_correlations_queryset_for_user(user=user),
        to_attr="prefetched_linked_job_postings",
    )
    qs = Candidate.objects.select_related("user", "linkedin_raw_data").prefetch_related(link_prefetch)
    return apply_user_visibility(qs, user, company_id=company_id)


def get_candidate_write_queryset(*, user=None, company_id: str | None = None) -> QuerySet[Candidate]:
    """Visibility-scoped candidates without list annotations or detail prefetches."""
    return apply_user_visibility(Candidate.objects.all(), user, company_id=company_id)


def _decimal_or_none(value: Any) -> Decimal | None:
    if value is None or value == "":
        return None
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        return None


def _date_or_none(value: Any) -> date | None:
    if value is None or value == "":
        return None
    if isinstance(value, date):
        return value
    parsed = parse_date(str(value))
    return parsed


def _apply_range_filter(qs, *, field: str, min_value, max_value):
    """Apply gte/lte filters; skip the pair when min > max (invalid range)."""
    if min_value is not None and max_value is not None and min_value > max_value:
        return qs
    if min_value is not None:
        qs = qs.filter(**{f"{field}__gte": min_value})
    if max_value is not None:
        qs = qs.filter(**{f"{field}__lte": max_value})
    return qs


def _get_param(params, key: str) -> str:
    """First value for key from QueryDict or mapping; stripped."""
    if hasattr(params, "get"):
        raw = params.get(key)
    else:
        raw = params.get(key) if isinstance(params, dict) else None
    if raw is None:
        return ""
    return str(raw).strip()


def _designation_search_variants(designation: str) -> list[str]:
    """
    Spelling variants for designation ``icontains`` matching.

    Best-match passes the job title as the search string; candidate fields must
    contain that substring. Common résumé typos (e.g. *Seniour* vs *Senior*)
    would otherwise drop valid matches. Whole-word replacement keeps noise
    low (e.g. avoids mangling *seniority*).
    """
    d = (designation or "").strip()
    if not d:
        return []
    variants: list[str] = []
    seen: set[str] = set()

    def add(s: str) -> None:
        t = s.strip()
        if not t:
            return
        key = t.casefold()
        if key not in seen:
            seen.add(key)
            variants.append(t)

    add(d)
    word_pairs = (
        (r"\bsenior\b", "seniour"),
        (r"\bseniour\b", "senior"),
        (r"\bprincipal\b", "principle"),
        (r"\bprinciple\b", "principal"),
    )
    for pattern, repl in word_pairs:
        if re.search(pattern, d, re.IGNORECASE):
            alt = re.sub(pattern, repl, d, count=1, flags=re.IGNORECASE)
            add(alt)
    return variants


def _status_filter_values(params) -> list[str]:
    """Normalized status values from list query params (lowercase), or empty if unset/all."""
    st = _get_param(params, "status")
    if not st or st.lower() in ("all", "all status", ""):
        return []
    if "," in st:
        return [part.strip().lower() for part in st.split(",") if part.strip()]
    return [st.lower()]


def apply_candidate_list_base_scope(
    qs: QuerySet[Candidate],
    params,
) -> QuerySet[Candidate]:
    """
    Default Candidates table scope: active rows only; hide rejected unless the
    client explicitly filters by rejected status.
    """
    qs = qs.filter(is_active=True)
    status_values = _status_filter_values(params)
    if status_values:
        if CandidateStatus.REJECTED.value in status_values:
            return qs
        return qs.exclude(status=CandidateStatus.REJECTED)
    return qs.exclude(status=CandidateStatus.REJECTED)


def _designation_fuzzy_enabled(params) -> bool:
    """True when best-match (or tests) enable pg_trgm designation similarity."""
    if hasattr(params, "get"):
        raw = params.get("designation_fuzzy")
    else:
        raw = params.get("designation_fuzzy") if isinstance(params, dict) else None
    if raw is True:
        return True
    if raw is False or raw is None:
        return False
    return str(raw).strip().lower() in ("1", "true", "yes", "on")


def apply_candidate_filters(
    qs: QuerySet[Candidate],
    params,
) -> QuerySet[Candidate]:
    """
    Apply only filters present in params (dynamic, minimal clauses).

    Supported keys:
      search, q — broad OR across name, email, phone, company, designations, title
      full_name — icontains
      designation — icontains on current_designation, industry_designation,
                    designation_applied_for, current_title (+ small static typo variants)
      designation_fuzzy — when truthy with designation, OR PostgreSQL trigram similarity
                    (best-match only; threshold from settings; manual list strips this param)
      skill — substring match against any element of skills[] (PostgreSQL unnest)
      years_exp_min, years_exp_max — Decimal range on years_of_experience
      current_ctc_min, current_ctc_max — Decimal range
      expected_ctc_min, expected_ctc_max — Decimal range
      notice_period — icontains
      expected_joining_from, expected_joining_to — date range (inclusive)
      status — exact match (case-insensitive), or comma-separated values for OR filtering
      candidate_coordinator_id — active link assigned to this coordinator user id
    """
    # Broad search (legacy-friendly: `search` is DRF default; `q` alias)
    broad = _get_param(params, "search") or _get_param(params, "q")
    if broad:
        like = f"%{broad}%"
        qs = qs.extra(
            where=[
                """(
                    candidate.full_name ILIKE %s OR candidate.primary_email ILIKE %s
                    OR COALESCE(candidate.phone, '') ILIKE %s
                    OR COALESCE(candidate.current_company, '') ILIKE %s
                    OR COALESCE(candidate.current_designation, '') ILIKE %s
                    OR COALESCE(candidate.industry_designation, '') ILIKE %s
                    OR COALESCE(candidate.designation_applied_for, '') ILIKE %s
                    OR COALESCE(candidate.current_title, '') ILIKE %s
                    OR EXISTS (
                        SELECT 1 FROM unnest(candidate.skills) AS _sk WHERE _sk::text ILIKE %s
                    )
                )"""
            ],
            params=[like, like, like, like, like, like, like, like, like],
        )

    name = _get_param(params, "full_name")
    if name:
        qs = qs.filter(full_name__icontains=name)

    des = _get_param(params, "designation")
    if des:
        des_q = Q()
        for variant in _designation_search_variants(des):
            des_q |= (
                Q(current_designation__icontains=variant)
                | Q(industry_designation__icontains=variant)
                | Q(designation_applied_for__icontains=variant)
                | Q(current_title__icontains=variant)
            )
        use_trigram = False
        threshold = 0.0
        if _designation_fuzzy_enabled(params):
            raw_thr = getattr(
                settings,
                "BEST_MATCH_DESIGNATION_TRIGRAM_THRESHOLD",
                0.35,
            )
            min_len = int(
                getattr(
                    settings,
                    "BEST_MATCH_DESIGNATION_TRIGRAM_MIN_LENGTH",
                    8,
                )
            )
            try:
                threshold = float(raw_thr)
            except (TypeError, ValueError):
                threshold = 0.0
            use_trigram = threshold > 0 and len(des) >= min_len

        if use_trigram:
            qs = qs.annotate(
                _bm_trgm_title=TrigramSimilarity("current_title", des),
                _bm_trgm_cdes=TrigramSimilarity("current_designation", des),
                _bm_trgm_dapp=TrigramSimilarity("designation_applied_for", des),
                _bm_trgm_ides=TrigramSimilarity("industry_designation", des),
            )
            sim_q = (
                Q(_bm_trgm_title__gte=threshold)
                | Q(_bm_trgm_cdes__gte=threshold)
                | Q(_bm_trgm_dapp__gte=threshold)
                | Q(_bm_trgm_ides__gte=threshold)
            )
            qs = qs.filter(des_q | sim_q)
        else:
            qs = qs.filter(des_q)

    skill = _get_param(params, "skill")
    if skill:
        qs = _apply_skill_substring_filter(qs, skill)

    y_min = _decimal_or_none(_get_param(params, "years_exp_min") or None)
    y_max = _decimal_or_none(_get_param(params, "years_exp_max") or None)
    qs = _apply_range_filter(
        qs, field="years_of_experience", min_value=y_min, max_value=y_max
    )

    c_min = _decimal_or_none(_get_param(params, "current_ctc_min") or None)
    c_max = _decimal_or_none(_get_param(params, "current_ctc_max") or None)
    qs = _apply_range_filter(qs, field="current_ctc", min_value=c_min, max_value=c_max)

    e_min = _decimal_or_none(_get_param(params, "expected_ctc_min") or None)
    e_max = _decimal_or_none(_get_param(params, "expected_ctc_max") or None)
    qs = _apply_range_filter(qs, field="expected_ctc", min_value=e_min, max_value=e_max)

    notice = _get_param(params, "notice_period")
    if notice:
        qs = qs.filter(notice_period__icontains=notice)

    j_from = _date_or_none(_get_param(params, "expected_joining_from") or None)
    j_to = _date_or_none(_get_param(params, "expected_joining_to") or None)
    qs = _apply_range_filter(qs, field="expected_joining", min_value=j_from, max_value=j_to)

    st = _get_param(params, "status")
    if st and st.lower() not in ("all", "all status", ""):
        if "," in st:
            status_values = [part.strip() for part in st.split(",") if part.strip()]
            if status_values:
                qs = qs.filter(status__in=status_values)
        else:
            qs = qs.filter(status__iexact=st)

    coord_raw = _get_param(params, "candidate_coordinator_id")
    if coord_raw not in (None, ""):
        try:
            coord_id = int(str(coord_raw).strip())
        except (TypeError, ValueError):
            pass
        else:
            coord_link = CandidateJobCorelation.objects.filter(
                candidate_id=OuterRef("pk"),
                candidate_coordinator_id=coord_id,
                is_active=True,
            )
            qs = qs.filter(Exists(coord_link))

    return qs


def validate_accessible_job_description_id(
    *,
    user,
    company_id,
    value,
    existing_recruiter_job_ids: set[int] | None = None,
) -> int:
    """Validate that a recruiter may reference a job for candidate linking writes."""
    try:
        parsed = int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError("Must be a valid integer job id.") from exc

    if not user or not getattr(user, "is_authenticated", False):
        raise ValueError("Authentication required.")

    from apps.jobs import selectors as job_selectors

    if job_selectors.job_qs_linkable_for_user(
        user=user,
        company_id=company_id,
    ).filter(pk=parsed).exists():
        return parsed

    existing_ids = existing_recruiter_job_ids or set()
    if parsed in existing_ids:
        visible = (
            job_selectors.get_job_queryset_for_user(
                user=user,
                company_id=company_id,
            )
            .filter(pk=parsed)
            .exists()
        )
        if visible:
            return parsed

    raise ValueError("Invalid or inaccessible job description.")


def _apply_skill_substring_filter(qs: QuerySet[Candidate], term: str) -> QuerySet[Candidate]:
    """Match candidates where any skills[] element contains term (case-insensitive)."""
    if not term or not term.strip():
        return qs
    like = f"%{term.strip()}%"
    # Table name from Candidate.Meta.db_table
    return qs.extra(
        where=[
            "EXISTS (SELECT 1 FROM unnest(candidate.skills) AS _sk WHERE _sk::text ILIKE %s)",
        ],
        params=[like],
    )


def get_candidate_visibility_queryset(*, user=None, company_id: str | None = None) -> QuerySet[Candidate]:
    """Lightweight queryset (no annotations) for autosuggest."""
    qs = Candidate.objects.all()
    return apply_user_visibility(qs, user, company_id=company_id)


def get_candidate_suggestions(
    *,
    user,
    field: str,
    q: str,
    limit: int = 10,
    company_id: str | None = None,
) -> list[str]:
    """
    Return up to `limit` distinct string suggestions for autosuggest.
    field: full_name | designation | skill | notice_period
    """
    q = (q or "").strip()
    if len(q) < 2:
        return []

    lim = max(1, min(int(limit), 25))
    base = get_candidate_visibility_queryset(user=user, company_id=company_id)

    if field == "full_name":
        rows = (
            base.filter(full_name__icontains=q)
            .values_list("full_name", flat=True)
            .distinct()
            .order_by("full_name")[:lim]
        )
        return list(rows)

    if field == "designation":
        seen: set[str] = set()
        out: list[str] = []
        for fld in (
            "current_designation",
            "industry_designation",
            "designation_applied_for",
            "current_title",
        ):
            for val in (
                base.filter(**{f"{fld}__icontains": q})
                .exclude(**{f"{fld}__isnull": True})
                .exclude(**{f"{fld}": ""})
                .values_list(fld, flat=True)
                .distinct()
                .order_by(fld)[: lim - len(out)]
            ):
                if not val or val in seen:
                    continue
                seen.add(val)
                out.append(val)
                if len(out) >= lim:
                    return out
        return out

    if field == "notice_period":
        rows = (
            base.filter(notice_period__icontains=q)
            .exclude(notice_period__isnull=True)
            .exclude(notice_period="")
            .values_list("notice_period", flat=True)
            .distinct()
            .order_by("notice_period")[:lim]
        )
        return list(rows)

    if field == "skill":
        return _get_skill_suggestions_sql(user=user, q=q, limit=lim, company_id=company_id)

    return []


def _get_skill_suggestions_sql(*, user, q: str, limit: int, company_id: str | None = None) -> list[str]:
    """Distinct skill tokens from visible candidates, ILIKE match."""
    scoped_ids = list(
        get_candidate_visibility_queryset(user=user, company_id=company_id)
        .values_list("pk", flat=True)
    )
    if not scoped_ids:
        return []

    like = f"%{q}%"
    sql = """
        SELECT DISTINCT trim(both FROM x) AS s
        FROM candidate, unnest(candidate.skills) AS x
        WHERE candidate.id = ANY(%s)
          AND candidate.is_active = TRUE
          AND trim(both FROM x::text) ILIKE %s
        ORDER BY 1
        LIMIT %s
    """
    params = [scoped_ids, like, limit]

    with connection.cursor() as cursor:
        cursor.execute(sql, params)
        return [row[0] for row in cursor.fetchall() if row and row[0]]


def apply_candidate_list_ordering(qs: QuerySet[Candidate], ordering: str | None) -> QuerySet[Candidate]:
    """
    Apply list/export ordering after filters/unions.

    ``current_location`` uses case-insensitive trimmed sort with empty values last
    for both ascending and descending order.
    """
    if not ordering:
        return qs

    raw = str(ordering).strip()
    if not raw:
        return qs

    desc = raw.startswith("-")
    field = raw[1:] if desc else raw

    if field == "current_location":
        qs = qs.annotate(
            _location_sort=Lower(Trim(Coalesce("current_location", Value("")))),
        ).annotate(
            _location_empty=Case(
                When(_location_sort="", then=Value(1)),
                default=Value(0),
                output_field=IntegerField(),
            ),
        )
        if desc:
            return qs.order_by("_location_empty", "-_location_sort", "pk")
        return qs.order_by("_location_empty", "_location_sort", "pk")

    order_expr = f"-{field}" if desc else field
    return qs.order_by(order_expr, "pk")


# Backwards compatibility: visible candidates without list annotations (counts, simple lookups)
def get_candidate_queryset(*, user=None, company_id: str | None = None) -> QuerySet[Candidate]:
    return get_candidate_visibility_queryset(user=user, company_id=company_id)


def candidate_primary_email_exists(*, email: str, exclude_pk: int | None = None) -> bool:
    """Return True when another active candidate already uses the email."""
    qs = Candidate.objects.filter(primary_email__iexact=email)
    if exclude_pk is not None:
        qs = qs.exclude(pk=exclude_pk)
    return qs.exists()
