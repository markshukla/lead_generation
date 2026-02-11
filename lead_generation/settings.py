"""
Django settings for vendor_management project.
"""

from pathlib import Path
import os
from datetime import timedelta
import environ

# ------------------------------------------------------------------------------
# Paths / env
# ------------------------------------------------------------------------------
BASE_DIR = Path(__file__).resolve().parent.parent
env = environ.Env(
    DEBUG=(bool, False),
)

# load env file: BASE_DIR/_env
environ.Env.read_env(os.path.join(BASE_DIR, ".env"))

PROJECT_NAME = env("DJANGO_PROJECT_NAME", default="lead_generation")  # change if needed

# ------------------------------------------------------------------------------
# Core security
# ------------------------------------------------------------------------------
SECRET_KEY = env("SECRET_KEY")
DEBUG = env.bool("DEBUG", default=False)

ALLOWED_HOSTS = env.list("ALLOWED_HOSTS", default=["localhost", "127.0.0.1", "13.127.171.230"])

# Optional: if behind proxy/load balancer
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
    "drf_spectacular",
    "corsheaders",
    'storages',
    'django.contrib.postgres', # For using PostgreSQL specific array fields and functionalities
    

    # user's installed apps
    "authentication",
    "core",
    "softdelete",
    "leads",
    "jobs",
    "communication",
    "candidates",
    "notes",
    "event_calendar",
    "notifications",
    "whatsapp",
]

AUTH_USER_MODEL = "authentication.User"

# ------------------------------------------------------------------------------
# Middleware
# ------------------------------------------------------------------------------
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",

    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",

    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

if DEBUG:
    INSTALLED_APPS += ["debug_toolbar"]
    MIDDLEWARE.insert(4, "debug_toolbar.middleware.DebugToolbarMiddleware")  

INTERNAL_IPS = env.list("INTERNAL_IPS", default=["127.0.0.1"])

# ------------------------------------------------------------------------------
# URLs / WSGI
# ------------------------------------------------------------------------------
ROOT_URLCONF = f"{PROJECT_NAME}.urls"
WSGI_APPLICATION = f"{PROJECT_NAME}.wsgi.application"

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
    
    DATABASES = {"default": env.db("DATABASE_URL")}
else:
    # SQLite fallback
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql_psycopg2",
            "NAME": env.str("DATABASE_NAME", default="postgres"),
            "USER": env.str("DATABASE_USER", default="postgres"),
            "PASSWORD": env.str("DATABASE_PASSWORD", default=""),
            "HOST": env.str("DATABASE_HOST", default="127.0.0.1"),
            "PORT": env.int("DATABASE_PORT", default=5432),
        }
    }


# DATABASES = {
#     "default": {
#         "ENGINE": "django.db.backends.sqlite3",
#         "NAME": BASE_DIR / "db.sqlite3",
#     }
# }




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
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=env.int("ACCESS_TOKEN_LIFETIME", default=30)),
    "REFRESH_TOKEN_LIFETIME": timedelta(minutes=env.int("REFRESH_TOKEN_LIFETIME", default=1440)),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
}

SPECTACULAR_SETTINGS = {
    "TITLE": env("API_TITLE", default="Lead Generation (CRM)"),
    "DESCRIPTION": env("API_DESCRIPTION", default="All APIs Documentation"),
    "VERSION": env("API_VERSION", default="1.0.0"),
    "SERVE_INCLUDE_SCHEMA": False,
    "SCHEMA_PATH_PREFIX": r"/api/",
}

# ------------------------------------------------------------------------------
# CORS
# ------------------------------------------------------------------------------

CORS_ORIGIN_ALLOW_ALL = env.bool("CORS_ORIGIN_ALLOW_ALL", default=DEBUG)
CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=[])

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
STATIC_ROOT = os.path.join(BASE_DIR, "staticfiles")  

STATICFILES_DIRS = [
    os.path.join(BASE_DIR, "static"),
]

MEDIA_URL = "/media/"
MEDIA_ROOT = os.path.join(BASE_DIR, "media")

USE_S3 = env.bool("USE_S3")

if USE_S3:
    AWS_ACCESS_KEY_ID = env.str("AWS_ACCESS_KEY_ID")
    AWS_SECRET_ACCESS_KEY = env.str("AWS_SECRET_ACCESS_KEY")
    AWS_S3_REGION_NAME = env.str("AWS_S3_REGION_NAME")
    AWS_STORAGE_BUCKET_NAME = env.str("AWS_STORAGE_BUCKET_NAME")
    AWS_S3_CUSTOM_DOMAIN = "{0}.s3.amazonaws.com".format(AWS_STORAGE_BUCKET_NAME)

    AWS_S3_OBJECT_PARAMETERS = {
        "CacheControl": "max-age=86400",
    }
    PUBLIC_MEDIA_LOCATION = "media"
    MEDIA_URL = f"https://{AWS_S3_CUSTOM_DOMAIN}/{PUBLIC_MEDIA_LOCATION}/"
    DEFAULT_FILE_STORAGE = "storages.backends.s3boto3.S3Boto3Storage"
else:
    MEDIA_ROOT = os.path.join(BASE_DIR, "media").replace("\\", "/")
    MEDIA_URL = "/media/"


# ------------------------------------------------------------------------------
# GeoIP / GeoLite2
# ------------------------------------------------------------------------------
# Path to GeoLite2-City.mmdb (optional). If placed in project root, it will be used automatically.
# You can set this in your _env file as GEOIP_DB_PATH or drop the mmdb file at BASE_DIR/GeoLite2-City.mmdb
default_geo_db = os.path.join(BASE_DIR, "GeoLite2-City.mmdb")
GEOIP_DB_PATH = env.str("GEOIP_DB_PATH", default=default_geo_db if os.path.exists(default_geo_db) else "")

# ------------------------------------------------------------------------------
# Default primary key field type
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# ------------------------------------------------------------------------------
# Optional: Security settings for production (enable when DEBUG=False)
# ------------------------------------------------------------------------------
if not DEBUG:
    
    SESSION_COOKIE_SECURE = env.bool("SESSION_COOKIE_SECURE", default=True)
    CSRF_COOKIE_SECURE = env.bool("CSRF_COOKIE_SECURE", default=True)
    SECURE_SSL_REDIRECT = env.bool("SECURE_SSL_REDIRECT", default=True)

    SECURE_HSTS_SECONDS = env.int("SECURE_HSTS_SECONDS", default=0)  
    SECURE_HSTS_INCLUDE_SUBDOMAINS = env.bool("SECURE_HSTS_INCLUDE_SUBDOMAINS", default=False)
    SECURE_HSTS_PRELOAD = env.bool("SECURE_HSTS_PRELOAD", default=False)




EMAIL_BACKEND = env("EMAIL_BACKEND", default='django.core.mail.backends.smtp.EmailBackend')
EMAIL_USE_TLS = env.bool("EMAIL_USE_TLS", default=True)
EMAIL_HOST = env("EMAIL_HOST")
EMAIL_PORT = env("EMAIL_PORT")
EMAIL_HOST_USER = env("EMAIL_HOST_USER")
EMAIL_USERNAME = env("EMAIL_USERNAME")
EMAIL_HOST_PASSWORD = env("EMAIL_HOST_PASSWORD")
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL")

# Social Authentication Settings
GOOGLE_DEBUG_TOKEN_URL = env("GOOGLE_DEBUG_TOKEN_URL")
GOOGLE_CLIENT_ID = env("GOOGLE_CLIENT_ID")
GOOGLE_CLIENT_ID_ANDROID = env("GOOGLE_CLIENT_ID_ANDROID")
GOOGLE_CLIENT_ID_IOS = env("GOOGLE_CLIENT_ID_IOS")
GOOGLE_CLIENT_ID_WEB = env("GOOGLE_CLIENT_ID_WEB")


FACEBOOK_USERINFO_URL = env("FACEBOOK_USERINFO_URL")
FACEBOOK_DEBUG_TOKEN_URL = env("FACEBOOK_DEBUG_TOKEN_URL")
FACEBOOK_APP_ID = env("FACEBOOK_APP_ID")
FACEBOOK_APP_SECRET = env("FACEBOOK_APP_SECRET")

LINKEDIN_CLIENT_ID = env("LINKEDIN_CLIENT_ID")
LINKEDIN_CLIENT_SECRET = env("LINKEDIN_CLIENT_SECRET")
LINKEDIN_DEBUG_TOKEN_URL = env("LINKEDIN_DEBUG_TOKEN_URL")
LINKEDIN_USERINFO_URL = env("LINKEDIN_USERINFO_URL")


# Microsoft Graph API Config
AZURE_CLIENT_ID = env("AZURE_CLIENT_ID")
AZURE_TENANT_ID = env("AZURE_TENANT_ID", default="consumers")  # Default to 'consumers' or use explicit Tenant ID
AZURE_AUTHORITY = f"https://login.microsoftonline.com/{AZURE_TENANT_ID}"

# Allowed Attachment Types
ALLOWED_ATTACHMENT_TYPES = set(env.list("ALLOWED_ATTACHMENT_TYPES", default=[".pdf", ".csv", ".xlsx", ".xls", ".doc", ".docx"]))


# Whatsapp API Configurations
# WHATSAPP_GRAPH_API_VERSION = env("WHATSAPP_GRAPH_API_VERSION", default="v19.0")
# WHATSAPP_GRAPH_API_BASE = env("WHATSAPP_GRAPH_API_BASE", default="https://graph.facebook.com")
# WHATSAPP_REQUEST_TIMEOUT = env.int("WHATSAPP_REQUEST_TIMEOUT", default=15)
# WHATSAPP_MAX_RETRIES = env.int("WHATSAPP_MAX_RETRIES", default=3)
# WHATSAPP_BACKOFF_FACTOR = env.float("WHATSAPP_BACKOFF_FACTOR", default=0.5)
# WHATSAPP_RETRY_STATUS_CODES = [int(x) for x in env.list("WHATSAPP_RETRY_STATUS_CODES", default=["429", "500", "502", "503", "504"])]


NOTIFICATIONS = {
    "EMAIL_ENABLED": env.bool("NOTIF_EMAIL_ENABLED", default=False),
    "INAPP_ENABLED": env.bool("NOTIF_INAPP_ENABLED", default=True),
    "DISPATCH_SYNC": env.bool("NOTIF_DISPATCH_SYNC", default=True),
    "ENABLED_CHANNELS": env.list("NOTIF_ENABLED_CHANNELS", default=["in_app"]),
}