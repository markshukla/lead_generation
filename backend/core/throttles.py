"""
Custom Throttle Classes
=======================
Reusable DRF throttle classes. Rate values live in
REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] (config/settings/base.py).
"""

from rest_framework.throttling import AnonRateThrottle, UserRateThrottle


class AuthRateThrottle(AnonRateThrottle):
    """Unauthenticated auth endpoints (login, OTP, password reset)."""
    scope = "auth"


class BulkEmailSendThrottle(UserRateThrottle):
    """Bulk email send / retry / cancel endpoints."""
    scope = "bulk_email_send"


class BulkEmailPreviewThrottle(UserRateThrottle):
    """Bulk email preview endpoint."""
    scope = "bulk_email_preview"
