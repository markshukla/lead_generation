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

application = get_asgi_application()
