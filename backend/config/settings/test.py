"""
Test settings for lead_generation project.

Used automatically by ``manage.py test`` (see manage.py). Keeps dev conveniences
out of the test run — notably Django Debug Toolbar, which blocks ``manage.py test``.
"""

from .base import *  # noqa

DEBUG = False

PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.MD5PasswordHasher",
]

EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
