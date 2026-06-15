"""Job-specific permission helpers."""

from __future__ import annotations

from typing import TYPE_CHECKING

from rest_framework.exceptions import PermissionDenied

from apps.companies import selectors as company_selectors
from apps.companies.choices import PermissionCodename
from apps.companies.services.company_service import user_has_permission

if TYPE_CHECKING:
    from apps.companies.models import Company
    from django.contrib.auth.models import AbstractBaseUser


def assert_user_can_archive_jobs(
    *,
    user: AbstractBaseUser,
    company_id: str | None = None,
    company: Company | None = None,
) -> None:
    """
    Require ``job.archive`` when a company context is present.

    Solo recruiters (no ``X-Company-Id``) remain governed by queryset ownership checks.
    """
    if getattr(user, "is_superuser", False) or getattr(user, "is_staff", False):
        return

    if not company_id:
        return

    resolved_company = company
    if resolved_company is None:
        membership = company_selectors.get_active_membership(user=user, company_id=company_id)
        resolved_company = membership.company if membership else None

    if resolved_company is None:
        raise PermissionDenied("Permission Denied: Invalid or unauthorized company access.")

    if not user_has_permission(
        user=user,
        company=resolved_company,
        permission_code=PermissionCodename.JOB_ARCHIVE,
    ):
        raise PermissionDenied(
            "Permission Denied: You do not have the required 'job.archive' permission for this company."
        )
