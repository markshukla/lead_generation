"""
Test settings for lead_generation project.

Used automatically by ``manage.py test`` and pytest (``DJANGO_SETTINGS_MODULE``).
Keeps dev conveniences out of the test run — notably Django Debug Toolbar.

Tests always use a **local** PostgreSQL instance by default. They never inherit
``DATABASE_HOST`` from ``.env`` (Supabase/remote), which is unreachable in most
local/CI runs and caused mass ``OperationalError`` failures.
"""

import getpass
import os

from django.db.backends.signals import connection_created

from .base import *  # noqa

DEBUG = False

PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.MD5PasswordHasher",
]

EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
USE_S3 = False
USE_LOCAL_MEDIA = True
DEFAULT_FILE_STORAGE = "django.core.files.storage.FileSystemStorage"
STORAGE_BACKEND = "local"

# Outlook Graph — present in tests so bulk/send APIs pass factory checks; real Graph is mocked.
AZURE_TENANT_ID = "test-tenant-id"
AZURE_CLIENT_ID = "test-client-id"
AZURE_CLIENT_SECRET = "test-client-secret"
AZURE_AUTHORITY = f"https://login.microsoftonline.com/{AZURE_TENANT_ID}"
OUTLOOK_MAILBOX = "shared@test.example.com"

# ------------------------------------------------------------------------------
# Test database — local PostgreSQL only (override remote .env host)
# ------------------------------------------------------------------------------
# Set TEST_DATABASE_* in the environment or .env to customize.
# Defaults: 127.0.0.1:5432, OS user (trust auth on Homebrew Postgres), lead_generation DB.

_test_db_name = os.environ.get("TEST_DATABASE_NAME", "lead_generation")
_test_db_user = os.environ.get("TEST_DATABASE_USER") or getpass.getuser()
_test_db_password = os.environ.get("TEST_DATABASE_PASSWORD", "")
_test_db_host = os.environ.get("TEST_DATABASE_HOST", "127.0.0.1")
_test_db_port = int(os.environ.get("TEST_DATABASE_PORT", "5432"))
_test_db_test_name = os.environ.get("TEST_DATABASE_TEST_NAME", f"test_{_test_db_name}")

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": _test_db_name,
        "USER": _test_db_user,
        "PASSWORD": _test_db_password,
        "HOST": _test_db_host,
        "PORT": _test_db_port,
        "OPTIONS": {},
        "TEST": {
            "NAME": _test_db_test_name,
        },
    }
}

# Production may set lead_generations schema via base.py; tests use public only.
connection_created.disconnect(dispatch_uid="set_postgres_search_path")
DATABASE_SEARCH_PATH = ""
