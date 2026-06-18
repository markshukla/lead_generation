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


class CompanyMemberListAPIView(SuccessResponseEnvelopeMixin, APIView):
    """
    List active members for the company in ``X-Company-Id``.

  Used to populate job-owner and similar assignee dropdowns.
    """

    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=["Companies"],
        summary="List active company members",
        description=(
            "Returns active members for the company identified by ``X-Company-Id``. "
            "When no company header is sent, returns only the authenticated user."
        ),
        responses={200: CompanyMemberUserListSerializer(many=True)},
    )
    def get(self, request):
        company_id = request.headers.get("X-Company-Id")
        if not company_id:
            user = request.user
            return Response(
                {
                    "success": True,
                    "data": [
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
                    ],
                }
            )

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
