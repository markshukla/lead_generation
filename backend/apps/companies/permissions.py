import logging

from rest_framework import permissions
from django.utils.translation import gettext_lazy as _

from apps.companies.authorization_service import authorize
from apps.companies.messages import PERMISSION_DENIED_USER_MESSAGE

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
    """

    def get_company_id(self, request, view):
        """Extract company ID from headers or URL kwargs."""
        company_id = request.headers.get("X-Company-Id")
        if not company_id and hasattr(request, "parser_context"):
            kwargs = request.parser_context.get("kwargs", {})
            company_id = kwargs.get("company_pk") or kwargs.get("company_id")
        return company_id

    def get_required_permission(self, view):
        required_permission = getattr(view, "required_permission", None)
        if hasattr(view, "get_required_permission"):
            required_permission = view.get_required_permission()
        return required_permission

    def has_permission(self, request, view):
        # 0. First, verify the user is actually authenticated
        if not super().has_permission(request, view):
            return False

        required_permission = self.get_required_permission(view)

        if not required_permission:
            logger.warning(
                "HasCompanyPermission used on %s without required_permission — denying by default.",
                view.__class__.__name__,
            )
            self.message = _(PERMISSION_DENIED_USER_MESSAGE)
            return False

        expected_company_id = self.get_company_id(request, view)
        result = authorize(
            request.user,
            required_permission,
            company_id_header=expected_company_id,
        )

        if not result.allowed:
            self.message = _(PERMISSION_DENIED_USER_MESSAGE)
            return False

        request.authorization_context = result.context
        request.internal_role = result.internal_role

        if result.company_member and result.company:
            request.company = result.company
            request.company_member = result.company_member
            request.current_company = result.company
        elif result.context.value == "internal":
            request.company = getattr(request, "company", None)
            request.company_member = None
            request.current_company = None
        elif result.context.value == "external_client":
            request.company = getattr(request, "company", None)
            request.company_member = None
            request.current_company = None
            request.external_role = result.external_role
            request.assigned_client_organization_ids = result.assigned_client_organization_ids
        else:
            request.assigned_client_organization_ids = frozenset()
        return True
