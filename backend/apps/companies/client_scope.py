"""
Client organization scope for external client users (Phase 2).

Least-privilege candidate rule:
  External users see candidates only when linked via CandidateJobCorelation to a job
  whose lead.client_organization_id is in their active assignments.

  Shared candidate record (name, contact, resume on ``Candidate``) may appear for every
  client with an authorized job link. Client-specific data (per-job links, stages,
  interviews, notes tied to visible entities, export coordinator columns) must be scoped
  via ``filter_job_correlations_for_client_scope`` / visible job+candidate querysets —
  never inferred from global candidate visibility alone.
"""

from __future__ import annotations

from django.db.models import Exists, OuterRef, Q, QuerySet

from apps.companies.choices_account import UserAccountKind
from apps.companies.external_roles import is_external_client_user
from apps.companies.internal_roles import resolve_internal_role
from apps.companies.models import ClientUserAssignment


def user_requires_client_scope(user) -> bool:
    """True when API data must be filtered by assigned client organizations."""
    if user is None or not getattr(user, "is_authenticated", False):
        return False
    if getattr(user, "is_superuser", False):
        return False
    if resolve_internal_role(user) is not None:
        return False
    return is_external_client_user(user)


def get_active_client_organization_ids(user) -> frozenset[int]:
    """
    Active client organization PKs for an external user.

    Empty set means no client data is accessible (never treated as unrestricted).
    """
    if not is_external_client_user(user):
        return frozenset()
    ids = (
        ClientUserAssignment.objects.filter(
            user_id=user.pk,
            is_active=True,
            client_organization__is_active=True,
        )
        .values_list("client_organization_id", flat=True)
        .distinct()
    )
    return frozenset(ids)


def assert_client_organization_access(user, client_organization_id: int | None) -> bool:
    if client_organization_id is None:
        return False
    return int(client_organization_id) in get_active_client_organization_ids(user)


def apply_lead_client_scope(qs: QuerySet, *, user) -> QuerySet:
    if not user_requires_client_scope(user):
        return qs
    org_ids = get_active_client_organization_ids(user)
    if not org_ids:
        return qs.none()
    return qs.filter(client_organization_id__in=org_ids)


def apply_job_client_scope(qs: QuerySet, *, user) -> QuerySet:
    if not user_requires_client_scope(user):
        return qs
    org_ids = get_active_client_organization_ids(user)
    if not org_ids:
        return qs.none()
    return qs.filter(lead__client_organization_id__in=org_ids)


def apply_candidate_client_scope(qs: QuerySet, *, user) -> QuerySet:
    if not user_requires_client_scope(user):
        return qs
    org_ids = get_active_client_organization_ids(user)
    if not org_ids:
        return qs.none()
    from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation

    linked = CandidateJobCorelation.objects.filter(
        candidate_id=OuterRef("pk"),
        job_description__lead__client_organization_id__in=org_ids,
    )
    return qs.filter(Exists(linked)).distinct()


def filter_job_correlations_for_client_scope(qs: QuerySet, *, user) -> QuerySet:
    """Restrict candidate–job links to jobs under the user's assigned client orgs."""
    if not user_requires_client_scope(user):
        return qs
    org_ids = get_active_client_organization_ids(user)
    if not org_ids:
        return qs.none()
    return qs.filter(job_description__lead__client_organization_id__in=org_ids)
