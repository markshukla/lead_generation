from rest_framework.routers import DefaultRouter
from communication.views import EmailLogViewSet, LinkedInRawDataViewSet

router = DefaultRouter()


router.register(r'outlook_emails', EmailLogViewSet, basename='email-logs')
router.register(r'linkedin-raw-data', LinkedInRawDataViewSet, basename='linkedinrawdata')

urlpatterns = router.urls

