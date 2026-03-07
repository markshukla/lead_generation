import logging
from django.utils.deprecation import MiddlewareMixin
from django.http import JsonResponse
from apps.companies.models import Company, CompanyMember

logger = logging.getLogger(__name__)

class CompanyContextMiddleware(MiddlewareMixin):
    """
    Middleware to automatically resolve the Company Context for authenticated requests.
    
    It looks for 'X-Company-Id' in the request headers. If found, it validates that
    the company exists, is active, and the current user is an active member of it.
    
    It attaches:
      - request.company: The `Company` instance (or None)
      - request.company_member: The `CompanyMember` instance (or None)
    """

    def process_request(self, request):
        # Default to None
        request.company = None
        request.company_member = None

        company_id = request.headers.get('X-Company-Id')

        if not company_id:
            # We don't block requests without X-Company-Id here.
            # DRF view permissions (HasCompanyPermission) will block if required.
            return None
            
        if not request.user.is_authenticated:
            # If user is not authenticated, we can't resolve their membership.
            return None

        try:
            # Optimize fetching by selecting related member role
            member = CompanyMember.objects.select_related('company', 'role').get(
                company_id=company_id,
                user=request.user,
                is_active=True,
                company__is_active=True
            )
            
            request.company = member.company
            request.company_member = member
            
        except CompanyMember.DoesNotExist:
            # The company might not exist, might be inactive,
            # or the user might not be an active member.
            logger.warning(
                f"CompanyContextMiddleware: User {request.user.id} attempted to access "
                f"Company ID {company_id} but is not an active member."
            )
            # You can return JsonResponse({'detail': '...'}, status=403) here to strictly block,
            # but leaving it as None lets the view handle the permission denial,
            # which might be preferable for endpoints that gracefully fallback if company=None.
            # Based on user preference, we will let DRF block it if needed.
            pass

        return None
