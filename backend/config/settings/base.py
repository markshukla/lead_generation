"""
Django base settings for lead_generation project.
These settings are shared across all environments (dev, prod, etc.).
Environment-specific overrides live in dev.py / prod.py.
"""

from pathlib import Path
import os
from datetime import timedelta
import environ

# ------------------------------------------------------------------------------
# Paths / env
# ------------------------------------------------------------------------------
BASE_DIR = Path(__file__).resolve().parent.parent.parent  # project root
env = environ.Env(
    DEBUG=(bool, False),
)

environ.Env.read_env(os.environ.get("DJANGO_ENV_FILE", os.path.join(BASE_DIR, ".env")))

PROJECT_NAME = env("DJANGO_PROJECT_NAME", default="lead_generation")

# ------------------------------------------------------------------------------
# Core security
# ------------------------------------------------------------------------------
SECRET_KEY = env("SECRET_KEY")
DEBUG = env.bool("DEBUG", default=False)

ALLOWED_HOSTS = env.list(
    "ALLOWED_HOSTS",
    default=["localhost", "127.0.0.1", "0.0.0.0", "13.127.171.230"],
)

USE_X_FORWARDED_HOST = env.bool("USE_X_FORWARDED_HOST", default=False)
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

# ------------------------------------------------------------------------------
# Applications
# ------------------------------------------------------------------------------
INSTALLED_APPS = [
    # Third-party (Admin theme)
    "jazzmin",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",

    # Third-party
    "rest_framework",
    "rest_framework_simplejwt",
    "rest_framework_simplejwt.token_blacklist",
    "drf_spectacular",
    "corsheaders",
    "storages",
    "django.contrib.postgres",
    "phonenumber_field",

    # Root-level shared apps
    "core",
    "softdelete",
    "master",

    # apps/ feature apps
    "apps.authentication",
    "apps.leads",
    "apps.jobs",
    "apps.email_sync",
    "apps.candidates",
    "apps.notes",
    "apps.interviews",
    "apps.event_calendar",
    "apps.notifications",
    "apps.companies",
    "apps.benchpool",
]

AUTH_USER_MODEL = "authentication.User"

# Default region when parsing national-format numbers (e.g. 9876543210 → +91…)
PHONENUMBER_DEFAULT_REGION = env("PHONENUMBER_DEFAULT_REGION", default="IN")

# ------------------------------------------------------------------------------
# Middleware
# ------------------------------------------------------------------------------
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "core.middleware.request_logging.RequestLoggingMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "apps.companies.middleware.CompanyContextMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

INTERNAL_IPS = env.list("INTERNAL_IPS", default=["127.0.0.1"])

# ------------------------------------------------------------------------------
# URLs / WSGI / ASGI
# ------------------------------------------------------------------------------
ROOT_URLCONF = "config.settings.urls"
WSGI_APPLICATION = "config.settings.wsgi.application"

# ------------------------------------------------------------------------------
# Templates
# ------------------------------------------------------------------------------
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [os.path.join(BASE_DIR, "templates")],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

# ------------------------------------------------------------------------------
# Database
# ------------------------------------------------------------------------------
DATABASE_URL = env("DATABASE_URL", default=None)

if DATABASE_URL:
    DATABASES = {
        "default": env.db(),
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": env("DATABASE_NAME"),
            "USER": env("DATABASE_USER"),
            "PASSWORD": env("DATABASE_PASSWORD"),
            "HOST": env("DATABASE_HOST"),
            "PORT": env.int("DATABASE_PORT", default=5432),
        }
    }

SSL_MODE = env("DATABASE_SSLMODE", default=None)

if SSL_MODE:
    DATABASES["default"].setdefault("OPTIONS", {})
    DATABASES["default"]["OPTIONS"]["sslmode"] = SSL_MODE

DATABASE_SEARCH_PATH = env("DATABASE_SEARCH_PATH", default="")

if DATABASE_SEARCH_PATH:
    from django.db.backends.signals import connection_created

    def _set_search_path(sender, connection, **kwargs):
        if connection.vendor != "postgresql":
            return
        # Compatibility fallback for environments that do not already enforce
        # search_path at the database role level.
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT set_config('search_path', %s, false)",
                [DATABASE_SEARCH_PATH],
            )

    connection_created.connect(_set_search_path, dispatch_uid="set_postgres_search_path")
# ------------------------------------------------------------------------------
# Password validation
# ------------------------------------------------------------------------------
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# ------------------------------------------------------------------------------
# Service-to-service API (apps/authentication/views/service_views.py)
# ------------------------------------------------------------------------------
# Shared key other backends (BDMRecruitScrapper) send in the X-Service-Key header to call
# /auth/service/* without a user token. Empty = those endpoints are switched off.
SERVICE_API_KEY = env("SERVICE_API_KEY", default="")

# ------------------------------------------------------------------------------
# DRF / JWT
# ------------------------------------------------------------------------------
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": ("rest_framework.permissions.IsAuthenticated",),
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": env.int("PAGE_SIZE", default=10),
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": "30/minute",
        "user": "120/minute",
        "auth": "5/minute",
        "bulk_email_send": "12/minute",
        "bulk_email_preview": "60/minute",
    },
    "EXCEPTION_HANDLER": "core.exception_handler.custom_exception_handler",
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=env.int("ACCESS_TOKEN_LIFETIME", default=30)),
    "REFRESH_TOKEN_LIFETIME": timedelta(minutes=env.int("REFRESH_TOKEN_LIFETIME", default=1440)),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": False,
    "ALGORITHM": "HS256",
}

SPECTACULAR_SETTINGS = {
    "TITLE": env("API_TITLE", default="Lead Generation (CRM)"),
    "DESCRIPTION": env("API_DESCRIPTION", default="All APIs Documentation"),
    "VERSION": env("API_VERSION", default="1.0.0"),
    "SERVE_INCLUDE_SCHEMA": False,
    "SCHEMA_PATH_PREFIX": r"/api/",
    "COMPONENT_SECURITY_SCHEMES": {
        "bearerAuth": {
            "type": "http",
            "scheme": "bearer",
            "bearerFormat": "JWT",
            "description": "JWT access token from POST /auth/login/. Enter token only (no 'Bearer ' prefix).",
        },
    },
    "SECURITY": [{"bearerAuth": []}],
}

# ------------------------------------------------------------------------------
# CORS
# ------------------------------------------------------------------------------
CORS_ORIGIN_ALLOW_ALL = env.bool("CORS_ORIGIN_ALLOW_ALL", default=DEBUG)
CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=[])
CORS_ALLOW_HEADERS = [
    "accept",
    "accept-encoding",
    "authorization",
    "content-type",
    "dnt",
    "origin",
    "user-agent",
    "x-csrftoken",
    "x-requested-with",
    "x-company-id",
]
CORS_EXPOSE_HEADERS = ["Content-Disposition"]

# ------------------------------------------------------------------------------
# Internationalization
# ------------------------------------------------------------------------------
LANGUAGE_CODE = "en-us"
TIME_ZONE = env("TIME_ZONE", default="UTC")
USE_I18N = True
USE_TZ = True

# ------------------------------------------------------------------------------
# Static / Media
# ------------------------------------------------------------------------------
STATIC_URL = "/static/"
STATIC_ROOT = env.str("STATIC_ROOT", default=os.path.join(BASE_DIR, "staticfiles"))

STATICFILES_DIRS = [
    os.path.join(BASE_DIR, "static"),
]

MEDIA_URL = "/media/"
MEDIA_ROOT = env.str("MEDIA_ROOT", default=os.path.join(BASE_DIR, "media"))

PUBLIC_MEDIA_LOCATION = env.str("PUBLIC_MEDIA_LOCATION", default="media")
SUPABASE_URL = env.str("SUPABASE_URL", default="")
SUPABASE_SERVICE_ROLE_KEY = env.str("SUPABASE_SERVICE_ROLE_KEY", default="")
SUPABASE_STORAGE_BUCKET = env.str("SUPABASE_STORAGE_BUCKET", default="")

USE_S3 = env.bool("USE_S3", default=False)
USE_LOCAL_MEDIA = env.bool("USE_LOCAL_MEDIA", default=False)

if USE_S3:
    AWS_ACCESS_KEY_ID = env.str("AWS_ACCESS_KEY_ID")
    AWS_SECRET_ACCESS_KEY = env.str("AWS_SECRET_ACCESS_KEY")
    AWS_S3_REGION_NAME = env.str("AWS_S3_REGION_NAME")
    AWS_STORAGE_BUCKET_NAME = env.str("AWS_STORAGE_BUCKET_NAME")
    AWS_S3_CUSTOM_DOMAIN = "{0}.s3.amazonaws.com".format(AWS_STORAGE_BUCKET_NAME)
    AWS_S3_OBJECT_PARAMETERS = {
        "CacheControl": "max-age=86400",
    }
    MEDIA_URL = f"https://{AWS_S3_CUSTOM_DOMAIN}/{PUBLIC_MEDIA_LOCATION}/"
    DEFAULT_FILE_STORAGE = "storages.backends.s3boto3.S3Boto3Storage"
elif USE_LOCAL_MEDIA:
    MEDIA_ROOT = env.str("MEDIA_ROOT", default=os.path.join(BASE_DIR, "media").replace("\\", "/"))
    MEDIA_URL = "/media/"
    DEFAULT_FILE_STORAGE = "django.core.files.storage.FileSystemStorage"
else:
    DEFAULT_FILE_STORAGE = "core.storage.supabase_storage.SupabaseStorage"
    MEDIA_URL = "/media/"

# Derived label for logging/tests — not an env switch.
STORAGE_BACKEND = "s3" if USE_S3 else ("local" if USE_LOCAL_MEDIA else "supabase")

# ------------------------------------------------------------------------------
# GeoIP / GeoLite2
# ------------------------------------------------------------------------------
default_geo_db = os.path.join(BASE_DIR, "GeoLite2-City.mmdb")
GEOIP_DB_PATH = env.str(
    "GEOIP_DB_PATH",
    default=default_geo_db if os.path.exists(default_geo_db) else "",
)

# ------------------------------------------------------------------------------
# Default primary key field type
# ------------------------------------------------------------------------------
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# ------------------------------------------------------------------------------
# Email
# ------------------------------------------------------------------------------
EMAIL_BACKEND = env("EMAIL_BACKEND", default="django.core.mail.backends.smtp.EmailBackend")
EMAIL_USE_TLS = env.bool("EMAIL_USE_TLS", default=True)
EMAIL_HOST = env("EMAIL_HOST", default="")
EMAIL_PORT = env.int("EMAIL_PORT", default=587)
EMAIL_HOST_USER = env("EMAIL_HOST_USER", default="")
EMAIL_USERNAME = env("EMAIL_USERNAME", default="")
EMAIL_HOST_PASSWORD = env("EMAIL_HOST_PASSWORD", default="")
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", default=EMAIL_HOST_USER or "noreply@localhost")

# ------------------------------------------------------------------------------
# Social Authentication
# ------------------------------------------------------------------------------
GOOGLE_DEBUG_TOKEN_URL = env("GOOGLE_DEBUG_TOKEN_URL", default="")
GOOGLE_CLIENT_ID = env("GOOGLE_CLIENT_ID", default="")
GOOGLE_CLIENT_SECRET = env("GOOGLE_CLIENT_SECRET", default="")
GOOGLE_CLIENT_ID_ANDROID = env("GOOGLE_CLIENT_ID_ANDROID", default="")
GOOGLE_CLIENT_ID_IOS = env("GOOGLE_CLIENT_ID_IOS", default="")
GOOGLE_CLIENT_ID_WEB = env("GOOGLE_CLIENT_ID_WEB", default="")

FACEBOOK_USERINFO_URL = env("FACEBOOK_USERINFO_URL", default="")
FACEBOOK_DEBUG_TOKEN_URL = env("FACEBOOK_DEBUG_TOKEN_URL", default="")
FACEBOOK_APP_ID = env("FACEBOOK_APP_ID", default="")
FACEBOOK_APP_SECRET = env("FACEBOOK_APP_SECRET", default="")

LINKEDIN_CLIENT_ID = env("LINKEDIN_CLIENT_ID", default="")
LINKEDIN_CLIENT_SECRET = env("LINKEDIN_CLIENT_SECRET", default="")
LINKEDIN_DEBUG_TOKEN_URL = env("LINKEDIN_DEBUG_TOKEN_URL", default="")
LINKEDIN_USERINFO_URL = env("LINKEDIN_USERINFO_URL", default="")

# ------------------------------------------------------------------------------
# Microsoft / Azure
# ------------------------------------------------------------------------------
AZURE_CLIENT_ID = env("AZURE_CLIENT_ID", default="")
AZURE_CLIENT_SECRET = env("AZURE_CLIENT_SECRET", default="")
AZURE_TENANT_ID = env("AZURE_TENANT_ID", default="")
AZURE_AUTHORITY = f"https://login.microsoftonline.com/{AZURE_TENANT_ID}" if AZURE_TENANT_ID else ""
OUTLOOK_MAILBOX = env("OUTLOOK_MAILBOX", default="")
DEFAULT_SYNC_MAX_PAGES = env.int("DEFAULT_SYNC_MAX_PAGES", default=5)
MAX_EMAIL_BODY_LENGTH = env.int("MAX_EMAIL_BODY_LENGTH", default=50_000)
# Outlook incremental sync (Phase 1)
OUTLOOK_PAGE_SIZE = env.int("OUTLOOK_PAGE_SIZE", default=25)
OUTLOOK_MAX_PAGES_PER_SYNC = env.int("OUTLOOK_MAX_PAGES_PER_SYNC", default=2)
OUTLOOK_SYNC_MODE = env.str("OUTLOOK_SYNC_MODE", default="incremental")
OUTLOOK_SYNC_AUTO_PAGINATE = env.bool("OUTLOOK_SYNC_AUTO_PAGINATE", default=True)
OUTLOOK_SYNC_MAX_ROUNDS_PER_REQUEST = env.int("OUTLOOK_SYNC_MAX_ROUNDS_PER_REQUEST", default=50)
EMAIL_SYNC_MAX_REVISIONS = env.int("EMAIL_SYNC_MAX_REVISIONS", default=20)
SYNC_BODY_SNIPPET_LENGTH = env.int("SYNC_BODY_SNIPPET_LENGTH", default=2_000)
BULK_CREATE_BATCH_SIZE = env.int("BULK_CREATE_BATCH_SIZE", default=100)
GRAPH_MESSAGE_PAGE_SIZE = env.int("GRAPH_MESSAGE_PAGE_SIZE", default=50)
GMAIL_MESSAGE_PAGE_SIZE = env.int("GMAIL_MESSAGE_PAGE_SIZE", default=50)
# Candidate email threading / folder defaults (env-driven — no hardcoded folder names in code)
OUTLOOK_INBOX_FOLDER = env.str("OUTLOOK_INBOX_FOLDER", default="Inbox")
OUTLOOK_SENT_FOLDER = env.str("OUTLOOK_SENT_FOLDER", default="SentItems")
OUTLOOK_COMPANY_SENDER_LABEL = env.str("OUTLOOK_COMPANY_SENDER_LABEL", default="")
EMAIL_MAX_CC_RECIPIENTS = env.int("EMAIL_MAX_CC_RECIPIENTS", default=20)
EMAIL_MAX_BCC_RECIPIENTS = env.int("EMAIL_MAX_BCC_RECIPIENTS", default=20)
EMAIL_SYNC_BACKFILL_CHUNK_SIZE = env.int("EMAIL_SYNC_BACKFILL_CHUNK_SIZE", default=50)
CANDIDATE_MATCH_LINKEDIN_JSON_EMAIL_KEYS = env.list(
    "CANDIDATE_MATCH_LINKEDIN_JSON_EMAIL_KEYS",
    default=["email", "email_address", "work_email", "personal_email"],
)

# ------------------------------------------------------------------------------
# Frontend (for OAuth redirects)
# ------------------------------------------------------------------------------
FRONTEND_URL = env.str("FRONTEND_URL", default="http://localhost:3000")

# ------------------------------------------------------------------------------
# Attachments
# ------------------------------------------------------------------------------
ALLOWED_ATTACHMENT_TYPES = set(
    env.list("ALLOWED_ATTACHMENT_TYPES", default=[".pdf", ".csv", ".xlsx", ".xls", ".doc", ".docx"])
)

# ------------------------------------------------------------------------------
# Notifications
# ------------------------------------------------------------------------------
NOTIFICATIONS = {
    "EMAIL_ENABLED": env.bool("NOTIF_EMAIL_ENABLED", default=False),
    "INAPP_ENABLED": env.bool("NOTIF_INAPP_ENABLED", default=True),
    "DISPATCH_SYNC": env.bool("NOTIF_DISPATCH_SYNC", default=True),
    "ENABLED_CHANNELS": env.list("NOTIF_ENABLED_CHANNELS", default=["in_app"]),
}

# ------------------------------------------------------------------------------
# Logging Configuration (Dev + Prod Ready)
# ------------------------------------------------------------------------------
ENVIRONMENT = env.str("ENVIRONMENT", default="development")
LOG_LEVEL = "DEBUG" if ENVIRONMENT == "development" else "INFO"
LOG_SQL = env.bool("LOG_SQL", default=False)
SQL_LOG_LEVEL = "DEBUG" if LOG_SQL and ENVIRONMENT == "development" else "INFO"
ERROR_ONLY = ENVIRONMENT != "development"

# Ensure the logs directory exists to prevent ValueError on new environments
LOG_DIR = os.path.join(BASE_DIR, "logs")
os.makedirs(LOG_DIR, exist_ok=True)

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "filters": {
        "request_id": {
            "()": "core.middleware.request_logging.RequestIdFilter",
        }
    },
    "formatters": {
        "colored": {
            "()": "colorlog.ColoredFormatter",
            "format": "%(log_color)s[%(asctime)s] %(levelname)s [Req:%(request_id)s] [User:%(user_id)s] [%(request_path)s] [%(name)s:%(lineno)d] %(message)s",
            "datefmt": "%Y-%m-%d %H:%M:%S",
            "log_colors": {
                "DEBUG": "cyan",
                "INFO": "green",
                "WARNING": "yellow",
                "ERROR": "red",
                "CRITICAL": "bold_red",
            },
            "style": "%",
            "force_color": True,
        },
        "json": {
            "()": "core.middleware.request_logging.AppJsonFormatter",
            "format": "%(message)s",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "level": LOG_LEVEL,
            "formatter": "colored",
            "filters": ["request_id"],
        },
        "file_app": {
            "level": LOG_LEVEL,
            "class": "logging.handlers.RotatingFileHandler",
            "filename": os.path.join(LOG_DIR, "django.log"),
            "maxBytes": 1024 * 1024 * 50,  # 50 MB
            "backupCount": 7,
            "encoding": "utf-8",
            "formatter": "json",
            "filters": ["request_id"],
        },
        "file_error": {
            "level": "ERROR" if ERROR_ONLY else "WARNING",
            "class": "logging.handlers.RotatingFileHandler",
            "filename": os.path.join(LOG_DIR, "errors.log"),
            "maxBytes": 1024 * 1024 * 50,  # 50 MB
            "backupCount": 7,
            "encoding": "utf-8",
            "formatter": "json",
            "filters": ["request_id"],
        },
    },
    "root": {
        "handlers": ["console", "file_app", "file_error"],
        "level": LOG_LEVEL,
    },
    "loggers": {
        "django": {
            "handlers": ["console", "file_app", "file_error"],
            "level": LOG_LEVEL,
            "propagate": False,
        },
        # Third-party: Reduce noise from drf_spectacular / server requests if needed
        "django.server": {
            "handlers": ["console", "file_app", "file_error"],
            "level": "WARNING", # Only show 4xx/5xx in console, hide standard HTTP 200 GET logs
            "propagate": False,
        },
        
        # Suppress noise from the development autoreloader
        "django.utils.autoreload": {
            "handlers": ["console", "file_app", "file_error"],
            "level": "INFO", 
            "propagate": False,
        },
        
        # Suppress noisy KeyError traces from django-debug-toolbar rendering
        "django.template": {
            "handlers": ["console", "file_app", "file_error"],
            "level": "INFO", 
            "propagate": False,
        },
        # Keep app DEBUG logging intact while suppressing noisy PDF parser internals.
        "pdfminer": {
            "handlers": ["console", "file_app", "file_error"],
            "level": "WARNING",
            "propagate": False,
        },
        "pdfplumber": {
            "handlers": ["console", "file_app", "file_error"],
            "level": "WARNING",
            "propagate": False,
        },
        
        # Database Query Logging (Toggleable via .env)
        "django.db.backends": {
            "handlers": ["console", "file_app", "file_error"],
            "level": SQL_LOG_LEVEL,
            "propagate": False,
        },
    },
}

# ------------------------------------------------------------------------------
# Django cache
# ------------------------------------------------------------------------------
# Shared across Gunicorn workers when REDIS_CACHE_URL is set (production).
# Falls back to per-process LocMemCache for local dev when unset.
REDIS_CACHE_URL = env.str("REDIS_CACHE_URL", default="").strip()


def _caches_for_redis_url(redis_cache_url: str) -> dict:
    redis_cache_url = (redis_cache_url or "").strip()
    if redis_cache_url:
        return {
            "default": {
                "BACKEND": "django.core.cache.backends.redis.RedisCache",
                "LOCATION": redis_cache_url,
                "KEY_PREFIX": "crm",
                "TIMEOUT": 300,
            }
        }
    return {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "crm-project-default-cache",
        }
    }


CACHES = _caches_for_redis_url(REDIS_CACHE_URL)

# ------------------------------------------------------------------------------
# Auto-configure loggers for all local apps
# ------------------------------------------------------------------------------
for app in INSTALLED_APPS:
    if app.startswith("apps.") or app in ["core", "master", "softdelete"]:
        LOGGING["loggers"][app] = {
            "handlers": ["console", "file_app", "file_error"],
            "level": LOG_LEVEL,
            "propagate": False,  # Prevent logs from bubbling up to the root logger
        }


# ------------------------------------------------------------------------------
# Resume Parser — LLM (Gemini free tier by default)
# ------------------------------------------------------------------------------
# Shared between dev (.env) and prod (.env.prod). When GEMINI_API_KEY is empty
# or RESUME_LLM_PROVIDER="none", the AI fallback is silently skipped and the
# rule-based parser alone is used. This keeps the feature safe-by-default.
GEMINI_API_KEY = env.str("GEMINI_API_KEY", default="")
_RESUME_LLM_PROVIDER_ENV = env.str("RESUME_LLM_PROVIDER", default="").strip()
# If RESUME_LLM_PROVIDER is omitted, use Gemini only when a key exists so local
# dev does not advertise "configure GEMINI_API_KEY" banners on every weak parse.
RESUME_LLM_PROVIDER = (
    _RESUME_LLM_PROVIDER_ENV.lower()
    if _RESUME_LLM_PROVIDER_ENV
    else ("gemini" if GEMINI_API_KEY.strip() else "none")
)
RESUME_LLM_MODEL = env.str("RESUME_LLM_MODEL", default="gemini-2.5-flash-lite")
# Tried only when the primary model responds with a recoverable error
# (503 ServiceUnavailable, 504 DeadlineExceeded, 429 ResourceExhausted).
# Set to an empty string to disable the automatic fallback.
RESUME_LLM_FALLBACK_MODEL = env.str("RESUME_LLM_FALLBACK_MODEL", default="gemini-3.1-flash-lite")
RESUME_LLM_TIMEOUT_SECONDS = env.int("RESUME_LLM_TIMEOUT_SECONDS", default=12)
RESUME_LLM_MAX_RETRIES = env.int("RESUME_LLM_MAX_RETRIES", default=3)
RESUME_LLM_RETRY_INITIAL_SECONDS = env.float("RESUME_LLM_RETRY_INITIAL_SECONDS", default=0.5)
RESUME_LLM_RETRY_MAX_SECONDS = env.float("RESUME_LLM_RETRY_MAX_SECONDS", default=2.0)
RESUME_LLM_MAX_INPUT_CHARS = env.int("RESUME_LLM_MAX_INPUT_CHARS", default=12000)
RESUME_PARSE_CACHE_TTL_SECONDS = env.int("RESUME_PARSE_CACHE_TTL_SECONDS", default=3600)
RESUME_PARSE_CACHE_VERSION = env.str("RESUME_PARSE_CACHE_VERSION", default="v1")
# When True, resume + JD autofill always calls the LLM after rules (when provider configured).
# When False, LLM runs only when rule output is weak or JD sections are missing.
ENABLE_PARSE_LLM_ALWAYS = env.bool("ENABLE_PARSE_LLM_ALWAYS", default=False)
MAX_RESUME_FILE_SIZE_MB = env.float("MAX_RESUME_FILE_SIZE_MB", default=10.0)
MAX_JD_FILE_SIZE_MB = env.float("MAX_JD_FILE_SIZE_MB", default=10.0)

# Bulk email custom attachment uploads (Compose screen)
EMAIL_ATTACHMENT_MAX_FILE_SIZE_MB = env.int("EMAIL_ATTACHMENT_MAX_FILE_SIZE_MB", default=10)
EMAIL_ATTACHMENT_MAX_TOTAL_SIZE_MB = env.int("EMAIL_ATTACHMENT_MAX_TOTAL_SIZE_MB", default=25)
EMAIL_ATTACHMENT_ALLOWED_EXTENSIONS = [
    ext.strip().lower().lstrip(".")
    for ext in env.list(
        "EMAIL_ATTACHMENT_ALLOWED_EXTENSIONS",
        default=[
            "pdf",
            "doc",
            "docx",
            "xls",
            "xlsx",
            "csv",
            "ppt",
            "pptx",
            "txt",
            "jpg",
            "jpeg",
            "png",
            "zip",
        ],
    )
    if ext.strip()
]

MAX_RESUME_PAGES = env.int("MAX_RESUME_PAGES", default=20)
MAX_EXTRACTION_TIME_SECONDS = env.float("MAX_EXTRACTION_TIME_SECONDS", default=8.0)
MAX_OCR_PAGES = env.int("MAX_OCR_PAGES", default=3)
RESUME_EXTRACTION_POOL_SIZE = env.int("RESUME_EXTRACTION_POOL_SIZE", default=4)
RESUME_LLM_POOL_SIZE = env.int("RESUME_LLM_POOL_SIZE", default=2)
RESUME_EXTRACTION_MAX_INFLIGHT = env.int("RESUME_EXTRACTION_MAX_INFLIGHT", default=8)
RESUME_LLM_MAX_INFLIGHT = env.int("RESUME_LLM_MAX_INFLIGHT", default=4)
RESUME_EXTRACTION_QUEUE_WAIT_MS = env.int("RESUME_EXTRACTION_QUEUE_WAIT_MS", default=250)
RESUME_USE_SUBPROCESS_EXTRACTION = env.bool("RESUME_USE_SUBPROCESS_EXTRACTION", default=True)
RESUME_SUBPROCESS_BATCH_PDF_EXTRACTORS = env.bool("RESUME_SUBPROCESS_BATCH_PDF_EXTRACTORS", default=True)
RESUME_SUBPROCESS_KILL_GRACE_SECONDS = env.float("RESUME_SUBPROCESS_KILL_GRACE_SECONDS", default=1.0)
RESUME_DOCX_MAX_ZIP_MEMBERS = env.int("RESUME_DOCX_MAX_ZIP_MEMBERS", default=500)
RESUME_DOCX_MAX_UNCOMPRESSED_BYTES = env.int(
    "RESUME_DOCX_MAX_UNCOMPRESSED_BYTES",
    default=50 * 1024 * 1024,
)
RESUME_DOCX_MAX_COMPRESSION_RATIO = env.float("RESUME_DOCX_MAX_COMPRESSION_RATIO", default=100.0)
RESUME_OCR_ENABLED = env.bool("RESUME_OCR_ENABLED", default=True)
RESUME_OCR_LANGUAGES = env.str("RESUME_OCR_LANGUAGES", default="eng")
# Bulk POST /candidates/candidates/bulk-parse-resume/ (multipart, field: resumes)
RESUME_BULK_MAX_FILES = env.int("RESUME_BULK_MAX_FILES", default=20)

# When False, Short Listed / best-match pools include only explicit CandidateJobCorelation
# links — no title/experience rule matching from MATCH_RULES.
ENABLE_AUTO_SHORTLIST = env.bool("ENABLE_AUTO_SHORTLIST", default=True)

# Soft-deleted jobs: policy from JobSoftDeleteRetentionPolicy enum (never|30_days|60_days|90_days|custom).
# Default is never — automatic purge is opt-in via .env.
JOB_SOFT_DELETE_RETENTION_POLICY = env.str("JOB_SOFT_DELETE_RETENTION_POLICY", default="never")
JOB_SOFT_DELETE_RETENTION_DAYS = env.int("JOB_SOFT_DELETE_RETENTION_DAYS", default=None)

# Best-match designation: PostgreSQL pg_trgm similarity (list/export manual filters unchanged).
# Set threshold to 0 to disable trigram; typical 0.3–0.5.
BEST_MATCH_DESIGNATION_TRIGRAM_THRESHOLD = env.float(
    "BEST_MATCH_DESIGNATION_TRIGRAM_THRESHOLD",
    default=0.35,
)
BEST_MATCH_DESIGNATION_TRIGRAM_MIN_LENGTH = env.int(
    "BEST_MATCH_DESIGNATION_TRIGRAM_MIN_LENGTH",
    default=8,
)
# 0 = no aggregate size cap (not recommended in production; set in .env, e.g. 52428800 for 50 MiB)
RESUME_BULK_MAX_TOTAL_BYTES = env.int("RESUME_BULK_MAX_TOTAL_BYTES", default=0)

# ------------------------------------------------------------------------------
# WhatsApp (opt-in — default off; must not affect app when disabled)
# ------------------------------------------------------------------------------
ENABLE_WHATSAPP = env.bool("ENABLE_WHATSAPP", default=False)

if ENABLE_WHATSAPP:
    INSTALLED_APPS = ["daphne", *INSTALLED_APPS, "channels", "apps.whatsapp"]
    ASGI_APPLICATION = "config.settings.asgi.application"

    CELERY_BROKER_URL = env("CELERY_BROKER_URL", default="redis://localhost:6379/0")
    CELERY_RESULT_BACKEND = env("CELERY_RESULT_BACKEND", default="redis://localhost:6379/0")
    CELERY_ACCEPT_CONTENT = ["json"]
    CELERY_TASK_SERIALIZER = "json"

    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels_redis.core.RedisChannelLayer",
            "CONFIG": {
                "hosts": [env("REDIS_URL", default="redis://localhost:6379/1")],
            },
        },
    }

    WHATSAPP_ACCESS_TOKEN = env("WHATSAPP_TOKEN", default="")
    WHATSAPP_PHONE_NUMBER_ID = env("PHONE_NUMBER_ID", default="")
    WHATSAPP_VERIFY_TOKEN = env("VERIFY_TOKEN", default="lead_gen_secret_token")
    WHATSAPP_WABA_ID = env("WABA_ID", default="")
    WHATSAPP_APP_SECRET = env("WHATSAPP_APP_SECRET", default="")
