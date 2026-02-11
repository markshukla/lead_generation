from django.urls import path, include
from rest_framework.routers import DefaultRouter

from whatsapp.views import (
    whatsapp_webhook,
    WhatsAppAccountViewSet,
    WhatsAppMessageViewSet,
)

router = DefaultRouter()
router.register(r"whatsapp/accounts", WhatsAppAccountViewSet, basename="whatsapp-accounts")
router.register(r"whatsapp/messages", WhatsAppMessageViewSet, basename="whatsapp-messages")  

urlpatterns = [
    # Public webhook (Meta)
    path("webhooks/whatsapp/", whatsapp_webhook, name="whatsapp-webhook"),

    # Internal API (DRF)
    path("api/", include(router.urls)),
]
