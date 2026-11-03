"""Shared company + permission setup for candidate API tests."""

from django.contrib.auth import get_user_model
from django.core.management import call_command

from apps.companies.choices import PermissionCodename
from apps.companies.models import Company, CompanyMember, Permission, Role

User = get_user_model()


def grant_system_internal_role(user, *, role_name: str = "Admin") -> None:
    """Assign a system internal role (Phase 1 RBAC) for API tests without company header."""
    call_command("populate_permissions", verbosity=0)
    role = Role.objects.get(name=role_name, company__isnull=True)
    user.internal_role = role
    user.save(update_fields=["internal_role", "updated_at"])

# Company-scoped recruiter permissions for candidate/job-link API tests.
# Matches production Recruiter (job.update, interview.read) plus permissions
# enforced by endpoints these tests call: remove-from-shortlist (job.update),
# archive (job.archive), interview QnA PATCH (interview.update).
DEFAULT_CANDIDATE_JOB_LINK_PERMS = (
    PermissionCodename.CANDIDATE_CREATE,
    PermissionCodename.CANDIDATE_READ,
    PermissionCodename.CANDIDATE_UPDATE,
    PermissionCodename.CANDIDATE_DELETE,
    PermissionCodename.JOB_READ,
    PermissionCodename.JOB_UPDATE,
    PermissionCodename.JOB_ARCHIVE,
    PermissionCodename.INTERVIEW_CREATE,
    PermissionCodename.INTERVIEW_READ,
    PermissionCodename.INTERVIEW_UPDATE,
)


def ensure_permissions(*codes: str) -> None:
    for code in codes:
        Permission.objects.get_or_create(code=code, defaults={"name": str(code)})


def attach_company_recruiter_context(
    api_client,
    user,
    *,
    company_name: str = "Candidate Job Link Co",
    permission_codes: tuple[str, ...] = DEFAULT_CANDIDATE_JOB_LINK_PERMS,
) -> Company:
    """
    Authenticate ``user``, set ``X-Company-Id``, and grant RBAC permissions on a new company.
    """
    ensure_permissions(*permission_codes)
    company = Company.objects.create(name=company_name, created_by=user)
    role = Role.objects.create(name="Recruiter", company=company, is_editable=False)
    role.permissions.add(*Permission.objects.filter(code__in=permission_codes))
    CompanyMember.objects.create(company=company, user=user, role=role, is_active=True)
    api_client.force_authenticate(user=user)
    api_client.credentials(HTTP_X_COMPANY_ID=str(company.pk))
    return company
