from rest_framework.routers import DefaultRouter

from apps.email_sync.views.email_views import EmailLogViewSet, LinkedInRawDataViewSet

router = DefaultRouter()
router.register(r"", EmailLogViewSet, basename="email-logs")
router.register(r"linkedin-raw-data", LinkedInRawDataViewSet, basename="linkedinrawdata")

urlpatterns = router.urls
