import logging

from rest_framework import permissions
from rest_framework.exceptions import PermissionDenied
from django.utils.translation import gettext_lazy as _

from apps.companies.models import Company
from apps.companies.services.company_service import user_has_permission

logger = logging.getLogger(__name__)


class HasCompanyPermission(permissions.IsAuthenticated):
    """
    Custom DRF Permission class to verify if a user has a specific role-based
    permission within a company.
    
    It automatically inherits from `IsAuthenticated`, so it will verify the 
    user is logged in before checking company permissions.
    
    It expects the DRF ViewSet/APIView to define a `required_permission` attribute.
    Alternatively, for more granular control, views can override `get_required_permission()`.
    
    It looks for the company ID in the request headers (`X-Company-Id`) 
    or URL kwargs (`company_pk`).
    If not provided, and the user belongs to exactly one company, it defaults to that company.
    """

    def get_company_id(self, request, view):
        """Extract company ID from headers or URL kwargs."""
        company_id = request.headers.get("X-Company-Id")
        if not company_id and hasattr(request, "parser_context"):
            kwargs = request.parser_context.get("kwargs", {})
            company_id = kwargs.get("company_pk") or kwargs.get("company_id")
        return company_id

    def has_permission(self, request, view):
        # 0. First, verify the user is actually authenticated
        if not super().has_permission(request, view):
            return False

        # Superusers and staff bypass company permission checks
        if getattr(request.user, 'is_superuser', False) or getattr(request.user, 'is_staff', False):
            return True

        # 1. Determine what permission is required for this view/action
        required_permission = getattr(view, "required_permission", None)
        
        # If the view has a dynamic method for permissions based on action
        if hasattr(view, "get_required_permission"):
            required_permission = view.get_required_permission()

        if not required_permission:
            logger.warning(
                "HasCompanyPermission used on %s without required_permission — denying by default.",
                view.__class__.__name__,
            )
            return False

        # 2. Extract company expected for this request
        expected_company_id = self.get_company_id(request, view)
        
        # 3. Check if middleware successfully resolved the company context
        company = getattr(request, "company", None)
        company_member = getattr(request, "company_member", None)

        if not expected_company_id:
            # If a strict company is required but not provided in headers/URL,
            # try to fallback to the user's ONLY active company.
            from apps.companies.models import CompanyMember
            members = CompanyMember.objects.filter(
                user=request.user, 
                is_active=True, 
                company__is_active=True
            ).select_related('company', 'role')
            
            if members.count() == 1:
                company_member = members.first()
                company = company_member.company
                expected_company_id = str(company.id)
                request.company = company
                request.company_member = company_member
            else:
                self.message = _("Permission Denied: Missing X-Company-Id header or company ID in URL.")
                return False

        # Fallback: resolve company if middleware couldn't (e.g., due to DRF Token Auth) 
        # and it wasn't auto-resolved above.
        if not company or str(company.id) != str(expected_company_id):
            from apps.companies.models import CompanyMember
            try:
                company_member = CompanyMember.objects.select_related('company', 'role').get(
                    company_id=expected_company_id,
                    user=request.user,
                    is_active=True,
                    company__is_active=True
                )
                company = company_member.company
                request.company = company
                request.company_member = company_member
            except CompanyMember.DoesNotExist:
                self.message = _("Permission Denied: Invalid, inactive, or unauthorized company access.")
                return False

        if not company_member:
            self.message = _("Permission Denied: You are not an active member of this company.")
            return False

        # 4. Check the permission via the service (or directly via member.role)
        has_perm = user_has_permission(
            user=request.user,
            company=company,
            permission_code=required_permission
        )

        if not has_perm:
            self.message = _(f"Permission Denied: You do not have the required '{required_permission}' permission for this company.")
            return False
            
        request.current_company = company
        return True
