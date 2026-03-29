"""
core/serializers.py
===================
Shared, reusable serializers used across multiple apps.
"""

from django.contrib.auth import get_user_model
from rest_framework import serializers

User = get_user_model()


class UserMiniSerializer(serializers.ModelSerializer):
    """Minimal user representation — safe for API responses across all apps."""

    class Meta:
        model  = User
        fields = ("id", "first_name", "last_name", "email")
