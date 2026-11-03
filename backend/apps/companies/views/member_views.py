"""
Company member views.
"""

from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import extend_schema

from apps.companies import selectors as company_selectors
from apps.companies.permissions import HasCompanyPermission
from apps.companies.serializers.member_serializers import CompanyMemberUserListSerializer
from core.mixins import SuccessResponseEnvelopeMixin


def _solo_member_payload(user):
    return [
        {
            "id": None,
            "user": {
                "id": user.pk,
                "first_name": user.first_name,
                "last_name": user.last_name,
                "email": user.email,
            },
            "role_name": None,
        }
    ]


class CompanyMemberListAPIView(SuccessResponseEnvelopeMixin, APIView):
    """
    List active members for the company in ``X-Company-Id``.

    Used to populate job-owner and similar assignee dropdowns.
    When no company header is sent, resolves the user's company membership
    and returns all active team members (solo users still get only themselves).
    """

    permission_classes = [HasCompanyPermission]
    required_permission = "company_member.read"

    @extend_schema(
        tags=["Companies"],
        summary="List active company members",
        description=(
            "Returns active members for the company identified by ``X-Company-Id``. "
            "When the header is omitted, uses the user's active company membership. "
            "Users without a company receive only themselves."
        ),
        responses={200: CompanyMemberUserListSerializer(many=True)},
    )
    def get(self, request):
        company = getattr(request, "current_company", None) or getattr(request, "company", None)
        membership = getattr(request, "company_member", None)
        if company is None:
            header_company_id = request.headers.get("X-Company-Id")
            resolved_id = header_company_id or company_selectors.resolve_company_id_for_user(
                user=request.user,
                company_id_header=header_company_id,
            )
            if resolved_id:
                membership = company_selectors.resolve_company_membership(
                    user=request.user,
                    company_id_header=resolved_id,
                    allow_default=True,
                )
                if membership is not None:
                    company = membership.company
                    request.company = company
                    request.company_member = membership
                    request.current_company = company
        if company is None:
            if request.user.is_authenticated:
                return Response({"success": True, "data": _solo_member_payload(request.user)})
            return Response(
                {"success": False, "message": "Company context is required."},
                status=403,
            )

        members = company_selectors.get_active_members_for_company(company_id=str(company.pk))
        serializer = CompanyMemberUserListSerializer(members, many=True)
        return Response({"success": True, "data": serializer.data})
