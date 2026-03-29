from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.jobs.views import JobDescriptionViewSet

router = DefaultRouter()
router.register(r"job-descriptions", JobDescriptionViewSet, basename="job-description")

urlpatterns = router.urls
