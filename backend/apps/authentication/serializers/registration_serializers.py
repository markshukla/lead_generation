"""
Registration Serializers
========================
Covers:
  - ConfirmPasswordInMixin  → shared password-confirmation mixin
  - UserCreateSerializer    → new user registration (OTP-token gated)
"""


from rest_framework import serializers

from apps.authentication import helpers, services
from apps.authentication.models import User
from core.serializers import OptionalPhoneField


class ConfirmPasswordInMixin(serializers.Serializer):
    """Adds ``confirm_password`` field and validates it matches ``password``."""

    confirm_password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        validated = super().validate(attrs)
        return helpers.validate_confirm_password(validated)


class UserCreateSerializer(ConfirmPasswordInMixin, serializers.ModelSerializer):
    """
    Register a new user.

    Flow:
      1. Client completes OTP verification and receives a ``token``.
      2. Client submits this token with user details.
      3. We validate the token then create the user.
    """

    token = serializers.CharField(required=True, write_only=True)
    phone = OptionalPhoneField()

    class Meta:
        model = User
        fields = (
            "first_name", "last_name",
            "email", "phone",
            "password", "confirm_password",
            "profile_picture", "designation",
            "token",
        )
        extra_kwargs = {
            "password":        {"write_only": True},
            "profile_picture": {"required": False, "allow_null": True},
            "email":           {"required": False},
            "phone":           {"required": False},
            "designation":     {"required": False},
        }

    def create(self, validated_data):
        token = validated_data.pop("token")
        # Raises CustomValidationError if token is invalid / expired.
        services.validate_and_register_user(validated_data, token)

        raw_password = validated_data.pop("password")
        validated_data.pop("confirm_password", None)

        user = User(**validated_data)
        user.set_password(raw_password)
        user.save()
        return user
