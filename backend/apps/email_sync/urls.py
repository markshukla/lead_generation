from django.urls import path
from rest_framework.routers import DefaultRouter

from apps.email_sync.views.email_views import EmailLogViewSet, LinkedInRawDataViewSet
from apps.email_sync.views.conversation_thread_views import ConversationThreadViewSet
from apps.email_sync.views.gmail_connect_views import GmailConnectAPIView, GmailCallbackView
from apps.email_sync.views.bulk_email_views import (
    BulkEmailAttachmentDeleteAPIView,
    BulkEmailAttachmentUploadAPIView,
    BulkEmailBatchCancelAPIView,
    BulkEmailBatchDetailAPIView,
    BulkEmailBatchRetryAPIView,
    BulkEmailConfigAPIView,
    BulkEmailPreviewAPIView,
    BulkEmailSendAPIView,
)

router = DefaultRouter()
router.register(r"", EmailLogViewSet, basename="email-logs")
router.register(r"threads", ConversationThreadViewSet, basename="email-threads")
router.register(r"linkedin-raw-data", LinkedInRawDataViewSet, basename="linkedinrawdata")

urlpatterns = [
    path("gmail/connect/", GmailConnectAPIView.as_view(), name="gmail-connect"),
    path("gmail/callback/", GmailCallbackView.as_view(), name="gmail-callback"),
    path("bulk-email/config/", BulkEmailConfigAPIView.as_view(), name="bulk-email-config"),
    path("bulk-email/preview/", BulkEmailPreviewAPIView.as_view(), name="bulk-email-preview"),
    path("bulk-email/send/", BulkEmailSendAPIView.as_view(), name="bulk-email-send"),
    path("bulk-email/attachments/", BulkEmailAttachmentUploadAPIView.as_view(), name="bulk-email-attachment-upload"),
    path(
        "bulk-email/attachments/<int:attachment_id>/",
        BulkEmailAttachmentDeleteAPIView.as_view(),
        name="bulk-email-attachment-delete",
    ),
    path("bulk-email/batches/<int:batch_id>/", BulkEmailBatchDetailAPIView.as_view(), name="bulk-email-batch-detail"),
    path(
        "bulk-email/batches/<int:batch_id>/cancel/",
        BulkEmailBatchCancelAPIView.as_view(),
        name="bulk-email-batch-cancel",
    ),
    path(
        "bulk-email/batches/<int:batch_id>/retry/",
        BulkEmailBatchRetryAPIView.as_view(),
        name="bulk-email-batch-retry",
    ),
] + router.urls
