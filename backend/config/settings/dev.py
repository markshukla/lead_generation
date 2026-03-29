"""
Development settings for lead_generation project.
Inherits from base.py and enables debug-specific tools.
"""

from .base import *  # noqa

# ------------------------------------------------------------------------------
# Development overrides
# ------------------------------------------------------------------------------
DEBUG = True

# Django Debug Toolbar
INSTALLED_APPS += ["debug_toolbar"]  
MIDDLEWARE.insert(4, "debug_toolbar.middleware.DebugToolbarMiddleware")  
