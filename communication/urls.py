from django.urls import path, include
from rest_framework.routers import DefaultRouter
from communication.views import EmailLogViewSet

# 1. Initialize the Router
router = DefaultRouter()

# 2. Register the ViewSet
# This creates:
# GET  /api/communication/emails/      -> List all emails
# POST /api/communication/emails/sync/ -> Trigger the Sync
router.register(r'emails', EmailLogViewSet, basename='email-logs')

urlpatterns = [
    # Include all router URLs
    path('', include(router.urls)),
]
