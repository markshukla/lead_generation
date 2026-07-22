"""
Bench Pool Selectors
====================
Read/query helpers for BenchPoolCandidate.
"""

from __future__ import annotations

from django.db.models import Q, QuerySet

from apps.benchpool.models import BenchPoolCandidate


def apply_user_visibility(qs: QuerySet[BenchPoolCandidate], user) -> QuerySet[BenchPoolCandidate]:
    """Restrict queryset to records visible to the recruiter (non-staff)."""
    if user and not (getattr(user, "is_staff", False) or getattr(user, "is_superuser", False)):
        return qs.filter(Q(user=user) | Q(user__isnull=True))
    return qs


def get_benchpool_candidate_queryset(*, user=None) -> QuerySet[BenchPoolCandidate]:
    qs = BenchPoolCandidate.objects.select_related("user", "linkedin_raw_data")
    qs = apply_user_visibility(qs, user)
    return qs.order_by("-created_at")


def get_benchpool_candidate_by_id(*, pk: int, user=None) -> BenchPoolCandidate | None:
    return get_benchpool_candidate_queryset(user=user).filter(pk=pk).first()


def benchpool_primary_email_exists(*, email: str, exclude_pk: int | None = None) -> bool:
    qs = BenchPoolCandidate.objects.filter(primary_email__iexact=email, is_active=True)
    if exclude_pk is not None:
        qs = qs.exclude(pk=exclude_pk)
    return qs.exists()


def _get_param(params, key: str) -> str:
    if hasattr(params, "get"):
        raw = params.get(key)
    else:
        raw = params.get(key) if isinstance(params, dict) else None
    if raw is None:
        return ""
    return str(raw).strip()


def apply_benchpool_filters(qs: QuerySet[BenchPoolCandidate], params) -> QuerySet[BenchPoolCandidate]:
    """Apply dynamic list filters from query params."""
    search = _get_param(params, "search") or _get_param(params, "q")
    if search:
        qs = qs.filter(
            Q(full_name__icontains=search)
            | Q(primary_email__icontains=search)
            | Q(phone__icontains=search)
            | Q(current_company__icontains=search)
            | Q(current_designation__icontains=search)
            | Q(current_title__icontains=search)
        )

    status = _get_param(params, "status")
    if status:
        qs = qs.filter(status=status)

    source = _get_param(params, "source")
    if source:
        qs = qs.filter(source=source)

    skill = _get_param(params, "skill")
    if skill:
        qs = qs.filter(skills__icontains=skill)

    return qs
