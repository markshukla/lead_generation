"""
ASGI config for lead_generation project.

It exposes the ASGI callable as a module-level variable named ``application``.

For more information on this file, see
https://docs.djangoproject.com/en/4.2/howto/deployment/asgi/
"""

import os

from django.core.asgi import get_asgi_application

from core.multiprocessing_utils import configure_spawn_safe_multiprocessing

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.dev")

configure_spawn_safe_multiprocessing()

django_asgi_app = get_asgi_application()

from django.conf import settings

if getattr(settings, "ENABLE_WHATSAPP", False):
    from channels.auth import AuthMiddlewareStack
    from channels.routing import ProtocolTypeRouter, URLRouter

    from apps.whatsapp.routing import websocket_urlpatterns

    application = ProtocolTypeRouter(
        {
            "http": django_asgi_app,
            "websocket": AuthMiddlewareStack(
                URLRouter(
                    websocket_urlpatterns,
                )
            ),
        }
    )
else:
    application = django_asgi_app
