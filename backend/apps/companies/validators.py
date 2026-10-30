"""
Shared validation for assigning internal users within a company context.
"""

from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.companies import selectors as company_selectors

User = get_user_model()


def validate_assignable_company_member(
    *,
    assignee: User | None,
    request,
    field_label: str = "Assignee",
) -> User | None:
    """
    Ensure ``assignee`` is an active member of the current company (or self when solo).

    Superusers may assign any active user. Django admin ``is_staff`` alone does
    not bypass company membership checks for business data.
    """
    if assignee is None:
        return None
    if request is None or not getattr(request, "user", None) or not request.user.is_authenticated:
        raise serializers.ValidationError(
            f"Authentication required to assign a {field_label.lower()}."
        )
    user = request.user
    if user.is_superuser:
        return assignee
    company_id = company_selectors.resolve_company_id_for_user(
        user=user,
        company_id_header=request.headers.get("X-Company-Id"),
    )
    if company_id:
        member_ids = company_selectors.get_active_member_user_ids(company_id=company_id)
        if assignee.pk not in member_ids:
            raise serializers.ValidationError(
                f"{field_label} must be an active company member."
            )
        return assignee
    if assignee.pk != user.pk:
        raise serializers.ValidationError(
            f"You can only assign yourself as the {field_label.lower()}."
        )
    return assignee
