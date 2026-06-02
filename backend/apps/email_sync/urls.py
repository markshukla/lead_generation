from django.urls import path
from rest_framework.routers import DefaultRouter

from apps.email_sync.views.email_views import EmailLogViewSet, LinkedInRawDataViewSet
from apps.email_sync.views.conversation_thread_views import ConversationThreadViewSet
from apps.email_sync.views.gmail_connect_views import GmailConnectAPIView, GmailCallbackView

router = DefaultRouter()
router.register(r"", EmailLogViewSet, basename="email-logs")
router.register(r"threads", ConversationThreadViewSet, basename="email-threads")
router.register(r"linkedin-raw-data", LinkedInRawDataViewSet, basename="linkedinrawdata")

urlpatterns = [
    path("gmail/connect/", GmailConnectAPIView.as_view(), name="gmail-connect"),
    path("gmail/callback/", GmailCallbackView.as_view(), name="gmail-callback"),
] + router.urls
