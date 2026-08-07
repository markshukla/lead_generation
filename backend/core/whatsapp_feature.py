"""WhatsApp feature flag helpers."""

from django.conf import settings


def is_whatsapp_enabled() -> bool:
    return bool(getattr(settings, "ENABLE_WHATSAPP", False))
