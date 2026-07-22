from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.benchpool.views import BenchPoolCandidateViewSet

router = DefaultRouter()
router.register(r"candidates", BenchPoolCandidateViewSet, basename="benchpool-candidate")

urlpatterns = [
    path("", include(router.urls)),
]
