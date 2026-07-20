"""
Bulk email coordinator options — active company members the user may send as.
"""

from __future__ import annotations

from django.core.exceptions import ValidationError

from apps.authentication.models import User
from apps.companies import selectors as company_selectors


def _coordinator_display_name(user: User) -> str:
    name = f"{(user.first_name or '').strip()} {(user.last_name or '').strip()}".strip()
    return name or (user.email or "").strip() or f"User #{user.pk}"


def get_bulk_email_coordinators(*, user: User, company_id_header: str | None = None) -> list[User]:
    """Return deduplicated active coordinators sorted alphabetically by name."""
    company_id = company_selectors.resolve_company_id_for_user(
        user=user,
        company_id_header=company_id_header,
    )
    rows: list[User] = []
    seen_ids: set[int] = set()

    if not company_id:
        rows.append(user)
        seen_ids.add(user.pk)
    else:
        membership = company_selectors.get_active_membership(user=user, company_id=company_id)
        if membership is None:
            rows.append(user)
            seen_ids.add(user.pk)
        else:
            for member in company_selectors.get_active_members_for_company(company_id=company_id):
                coordinator = member.user
                if coordinator.pk in seen_ids:
                    continue
                seen_ids.add(coordinator.pk)
                rows.append(coordinator)

    rows.sort(
        key=lambda row: (
            _coordinator_display_name(row).lower(),
            (row.email or "").lower(),
            row.pk,
        )
    )
    return rows


def serialize_bulk_email_coordinator(user: User) -> dict[str, object]:
    name = _coordinator_display_name(user)
    email = (user.email or "").strip()
    if name and email:
        label = f"{name} ({email})"
    else:
        label = name or email or f"User #{user.pk}"
    return {
        "id": user.pk,
        "first_name": user.first_name or "",
        "last_name": user.last_name or "",
        "email": email,
        "recruiter_name": name,
        "recruiter_email": email,
        "label": label,
    }


def resolve_default_coordinator_id(*, coordinators: list[User], user: User) -> int | None:
    if not coordinators:
        return None
    for coordinator in coordinators:
        if coordinator.pk == user.pk:
            return coordinator.pk
    return coordinators[0].pk


def get_allowed_coordinator_ids(*, user: User, company_id_header: str | None = None) -> set[int]:
    return {row.pk for row in get_bulk_email_coordinators(user=user, company_id_header=company_id_header)}


def validate_merge_coordinator(
    *,
    user: User,
    merge_coordinator_id: int,
    company_id_header: str | None = None,
) -> User:
    allowed_ids = get_allowed_coordinator_ids(user=user, company_id_header=company_id_header)
    if merge_coordinator_id not in allowed_ids:
        raise ValidationError("merge_coordinator_id is invalid.")
    coordinator = User.objects.filter(pk=merge_coordinator_id).first()
    if coordinator is None:
        raise ValidationError("merge_coordinator_id is invalid.")
    return coordinator


def resolve_per_candidate_coordinator(
    *,
    candidate_id: int,
    coordinator_id: int | None = None,
    job_id: int | None = None,
    user: User | None = None,
    company_id_header: str | None = None,
) -> User | None:
    """Resolve the coordinator used for per-candidate merge (preview and send)."""
    if job_id is not None:
        from apps.candidates.models import CandidateJobCorelation

        link = (
            CandidateJobCorelation.objects.filter(
                candidate_id=candidate_id,
                job_description_id=job_id,
                is_active=True,
            )
            .select_related("candidate_coordinator")
            .first()
        )
        if link is not None and link.candidate_coordinator_id:
            return link.candidate_coordinator

    if coordinator_id:
        if user is not None:
            allowed_ids = get_allowed_coordinator_ids(
                user=user,
                company_id_header=company_id_header,
            )
            if coordinator_id not in allowed_ids:
                raise ValidationError("coordinator_id is invalid.")
        return User.objects.filter(pk=coordinator_id).first()

    return None
