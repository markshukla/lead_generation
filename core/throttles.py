"""
Custom Throttle Classes
=======================
Stricter rate limits for sensitive authentication endpoints
(login, registration, OTP, password reset).
"""

from rest_framework.throttling import AnonRateThrottle


class AuthRateThrottle(AnonRateThrottle):
    """5 requests/minute for unauthenticated auth endpoints."""
    scope = "auth"
