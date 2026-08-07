from django.conf import settings

if getattr(settings, "ENABLE_WHATSAPP", False):
    from .celery import app as celery_app

    __all__ = ("celery_app",)
