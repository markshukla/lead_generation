from django.urls import path
from rest_framework.routers import DefaultRouter

from apps.interviews.views import (
    InterviewQnAViewSet,
    InterviewStageChoicesView,
    JobScreeningOverviewView,
)

router = DefaultRouter()
router.register(r"qna", InterviewQnAViewSet, basename="interview-qna")

urlpatterns = [
    path(
        "stage-choices/",
        InterviewStageChoicesView.as_view(),
        name="interview-stage-choices",
    ),
    path(
        "jobs/<int:job_id>/screening-overview/",
        JobScreeningOverviewView.as_view(),
        name="job-screening-overview",
    ),
]

urlpatterns += router.urls
