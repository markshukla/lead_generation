from django.urls import path, include
from rest_framework.routers import DefaultRouter
from communication.views import EmailLogViewSet, LinkedInRawDataViewSet

router = DefaultRouter()


router.register(r'emails', EmailLogViewSet, basename='email-logs')
router.register(r'linkedin-raw-data', LinkedInRawDataViewSet, basename='linkedinrawdata')

urlpatterns = router.urls

