from django.urls import path, include
from rest_framework.routers import DefaultRouter

from .views import (
    WhatsAppContactViewSet,
    WhatsAppMessageViewSet,
    WhatsAppTemplateViewSet,
    WhatsAppWebhookViewSet,
)

router = DefaultRouter()
router.register(r"contacts", WhatsAppContactViewSet, basename="whatsapp-contacts")
router.register(r"messages", WhatsAppMessageViewSet, basename="whatsapp-messages")
router.register(r"templates", WhatsAppTemplateViewSet, basename="whatsapp-templates")

urlpatterns = [
    path(
        "webhook",
        WhatsAppWebhookViewSet.as_view({"get": "webhook", "post": "webhook"}),
    ),
    path(
        "webhook/",
        WhatsAppWebhookViewSet.as_view({"get": "webhook", "post": "webhook"}),
        name="whatsapp-webhook",
    ),
    path("", include(router.urls)),
]
