"""
Interview Views
===============
CRUD and overview endpoints for interview screening QnA.
"""

from rest_framework import status, viewsets
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import extend_schema, extend_schema_view

from core import custom_pagination
from core.mixins import SuccessResponseEnvelopeMixin
from apps.interviews.choices import InterviewStage
from apps.interviews import selectors
from apps.interviews import services
from apps.interviews.models import InterviewQnA
from apps.interviews.serializers import InterviewQnASerializer, ScreeningDefaultQuestionsSerializer

INTERVIEWS_TAG = ["Interviews"]


def _company_id(request):
    return request.headers.get("X-Company-Id") or None


@extend_schema_view(
    list=extend_schema(tags=INTERVIEWS_TAG),
    create=extend_schema(tags=INTERVIEWS_TAG),
    retrieve=extend_schema(tags=INTERVIEWS_TAG),
    update=extend_schema(tags=INTERVIEWS_TAG),
    partial_update=extend_schema(tags=INTERVIEWS_TAG),
    destroy=extend_schema(tags=INTERVIEWS_TAG),
)
class InterviewQnAViewSet(SuccessResponseEnvelopeMixin, viewsets.ModelViewSet):
    """CRUD for candidate/job interview QnA sessions."""

    queryset = InterviewQnA.objects.none()
    serializer_class = InterviewQnASerializer
    pagination_class = custom_pagination.CustomPagination

    def get_queryset(self):
        qp = self.request.query_params
        return selectors.get_interview_qna_queryset(
            user=self.request.user,
            company_id=_company_id(self.request),
            job_id=qp.get("job") or qp.get("job_id"),
            lead_id=qp.get("lead") or qp.get("lead_id"),
            candidate_id=qp.get("candidate") or qp.get("candidate_id"),
            interview_round=qp.get("interview_round"),
            interview_status=qp.get("interview_status"),
        )

    def perform_create(self, serializer):
        instance = services.create_interview_qna(
            validated_data=serializer.validated_data,
            user=self.request.user,
            company_id=_company_id(self.request),
        )
        serializer.instance = instance

    def perform_update(self, serializer):
        instance = services.update_interview_qna(
            instance=serializer.instance,
            validated_data=serializer.validated_data,
            user=self.request.user,
            company_id=_company_id(self.request),
        )
        serializer.instance = instance

    def perform_destroy(self, instance):
        services.delete_interview_qna(instance)


class JobScreeningOverviewView(SuccessResponseEnvelopeMixin, APIView):
    """Combined candidate + QnA payload for the Jobs QnA modal."""

    @extend_schema(tags=INTERVIEWS_TAG, summary="Job screening overview")
    def get(self, request, job_id: int):
        payload = services.build_screening_overview(
            user=request.user,
            company_id=_company_id(request),
            job_id=job_id,
        )
        return Response(payload, status=status.HTTP_200_OK)


class JobScreeningDefaultQuestionsView(SuccessResponseEnvelopeMixin, APIView):
    """Default screening questions for a job: GET all rounds, PUT one round."""

    @extend_schema(tags=INTERVIEWS_TAG, summary="List a job's default screening questions")
    def get(self, request, job_id: int):
        rows = services.list_screening_defaults(
            user=request.user,
            company_id=_company_id(request),
            job_id=job_id,
        )
        return Response(
            {"results": ScreeningDefaultQuestionsSerializer(rows, many=True).data},
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        tags=INTERVIEWS_TAG,
        summary="Save a job's default screening questions for one round",
        request=ScreeningDefaultQuestionsSerializer,
        responses=ScreeningDefaultQuestionsSerializer,
    )
    def put(self, request, job_id: int):
        serializer = ScreeningDefaultQuestionsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        instance = services.save_screening_defaults(
            user=request.user,
            company_id=_company_id(request),
            job_id=job_id,
            interview_round=serializer.validated_data["interview_round"],
            questions=serializer.validated_data["questions"],
        )
        return Response(ScreeningDefaultQuestionsSerializer(instance).data, status=status.HTTP_200_OK)


class InterviewStageChoicesView(SuccessResponseEnvelopeMixin, APIView):
    """Stage choices sourced from apps.interviews.choices.InterviewStage."""

    @extend_schema(tags=INTERVIEWS_TAG, summary="Interview QnA stage choices")
    def get(self, request):
        return Response(
            {
                "choices": [
                    {"value": value, "label": label}
                    for value, label in InterviewStage.choices
                ]
            },
            status=status.HTTP_200_OK,
        )
