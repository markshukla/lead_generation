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

# Outlook Graph — present in tests so bulk/send APIs pass factory checks; real Graph is mocked.
AZURE_TENANT_ID = "test-tenant-id"
AZURE_CLIENT_ID = "test-client-id"
AZURE_CLIENT_SECRET = "test-client-secret"
AZURE_AUTHORITY = f"https://login.microsoftonline.com/{AZURE_TENANT_ID}"
OUTLOOK_MAILBOX = "shared@test.example.com"
