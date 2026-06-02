"""
Development settings for lead_generation project.
Inherits from base.py and enables debug-specific tools.
"""

from debug_toolbar.middleware import show_toolbar as debug_toolbar_show

from .base import *  # noqa

# ------------------------------------------------------------------------------
# Development overrides
# ------------------------------------------------------------------------------
DEBUG = True

# Django Debug Toolbar
INSTALLED_APPS += ["debug_toolbar"]
MIDDLEWARE.insert(4, "debug_toolbar.middleware.DebugToolbarMiddleware")


def show_toolbar(request):
    """Disable toolbar on email sync routes (large SQL breaks sqlparse)."""
    path = getattr(request, "path", "") or ""
    if path.startswith("/emails/"):
        return False
    return debug_toolbar_show(request)


DEBUG_TOOLBAR_CONFIG = {
    "SHOW_TOOLBAR_CALLBACK": "config.settings.dev.show_toolbar",
    "DISABLE_PANELS": ["debug_toolbar.panels.sql.SQLPanel"],
}
