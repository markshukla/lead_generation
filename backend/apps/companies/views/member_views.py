"""
Company member views.
"""

from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import extend_schema

from apps.companies import selectors as company_selectors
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

    permission_classes = [IsAuthenticated]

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
        company_id = company_selectors.resolve_company_id_for_user(
            user=request.user,
            company_id_header=request.headers.get("X-Company-Id"),
        )
        if not company_id:
            return Response({"success": True, "data": _solo_member_payload(request.user)})

        membership = company_selectors.get_active_membership(
            user=request.user,
            company_id=company_id,
        )
        if membership is None:
            return Response(
                {"success": False, "message": "You are not an active member of this company."},
                status=403,
            )

        members = company_selectors.get_active_members_for_company(company_id=company_id)
        serializer = CompanyMemberUserListSerializer(members, many=True)
        return Response({"success": True, "data": serializer.data})
