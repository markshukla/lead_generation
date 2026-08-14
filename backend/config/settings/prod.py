"""
Production settings for lead_generation project.
Inherits from base.py and enforces strict security settings.
Set DJANGO_SETTINGS_MODULE=config.settings.prod on the production server.
"""

from pathlib import Path
import os
import environ
from .base import *  

# Load production-specific env file
BASE_DIR = Path(__file__).resolve().parent.parent.parent
env = environ.Env()
env_file = os.environ.get("DJANGO_ENV_FILE")
if not env_file:
    prod_env = os.path.join(BASE_DIR, ".env.prod")
    env_file = prod_env if os.path.exists(prod_env) else os.path.join(BASE_DIR, ".env")
environ.Env.read_env(env_file)

# Short Listed / best-match: when False, only explicit CandidateJobCorelation links count.
ENABLE_AUTO_SHORTLIST = env.bool("ENABLE_AUTO_SHORTLIST", default=True)

# ------------------------------------------------------------------------------
# Production overrides
# ------------------------------------------------------------------------------
DEBUG = False

# Override these from .env / .env.prod on the server
SECRET_KEY = env("SECRET_KEY", default=SECRET_KEY if 'SECRET_KEY' in globals() else "django-insecure-prod-placeholder")
ALLOWED_HOSTS = env.list("ALLOWED_HOSTS", default=ALLOWED_HOSTS if 'ALLOWED_HOSTS' in globals() else ["*"])
CORS_ORIGIN_ALLOW_ALL = False
CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=[])

# ------------------------------------------------------------------------------
# Security hardening
# ------------------------------------------------------------------------------
SESSION_COOKIE_SECURE = env.bool("SESSION_COOKIE_SECURE", default=True)
CSRF_COOKIE_SECURE = env.bool("CSRF_COOKIE_SECURE", default=True)
SECURE_SSL_REDIRECT = env.bool("SECURE_SSL_REDIRECT", default=True)

SECURE_HSTS_SECONDS = env.int("SECURE_HSTS_SECONDS", default=31536000)  # 1 year
SECURE_HSTS_INCLUDE_SUBDOMAINS = env.bool("SECURE_HSTS_INCLUDE_SUBDOMAINS", default=True)
SECURE_HSTS_PRELOAD = env.bool("SECURE_HSTS_PRELOAD", default=True)

# ------------------------------------------------------------------------------
# Sentry Error Tracking (Production)
# ------------------------------------------------------------------------------
SENTRY_DSN = env.str("SENTRY_DSN", default="")

if SENTRY_DSN:
    import sentry_sdk
    from sentry_sdk.integrations.django import DjangoIntegration
    from sentry_sdk.integrations.logging import LoggingIntegration
    import logging

    sentry_logging = LoggingIntegration(
        level=logging.INFO,        # Capture info and above as breadcrumbs
        event_level=logging.ERROR  # Send errors as events
    )

    sentry_sdk.init(
        dsn=SENTRY_DSN,
        integrations=[DjangoIntegration(), sentry_logging],
        traces_sample_rate=env.float("SENTRY_TRACES_SAMPLE_RATE", default=0.2),
        send_default_pii=True,
        environment=env.str("ENVIRONMENT", default="production"),
    )
