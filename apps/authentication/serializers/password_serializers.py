"""
Password Serializers
====================
Covers:
  - PasswordResetSendOTPSerializer    → send OTP for reset
  - PasswordResetVerifyOTPSerializer  → verify OTP, get temp token
  - PasswordResetSerializer           → consume token, set new password
  - UpdatePasswordSerializer          → change password (authenticated)
"""

import phonenumbers

from rest_framework import serializers

from apps.authentication import selectors as auth_selectors
from apps.authentication import services
from apps.authentication.helpers import validate_email_or_phone_exist
from core.validations import CustomValidationError


class PasswordResetSendOTPSerializer(serializers.Serializer):
    """Step 1 — request a password-reset OTP."""

    email = serializers.EmailField(required=False)
    phone = serializers.CharField(required=False)

    def validate_phone(self, value):
        if not value:
            return value
        try:
            parsed = phonenumbers.parse(value, None)
            if not phonenumbers.is_valid_number(parsed):
                raise serializers.ValidationError("Invalid phone number.")
            return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
        except phonenumbers.NumberParseException:
            raise serializers.ValidationError("Invalid phone number format.")

    def validate(self, attrs):
        validate_email_or_phone_exist(attrs)

        email = attrs.get("email")
        phone = attrs.get("phone")

        if email and not auth_selectors.user_email_exists(email=email):
            raise CustomValidationError({"message": "No account found with this email."})
        if phone and not auth_selectors.user_phone_exists(phone=phone):
            raise CustomValidationError({"message": "No account found with this phone number."})

        return attrs

    def send_otp(self) -> dict:
        return services.send_password_reset_otp(
            email=self.validated_data.get("email"),
            phone=self.validated_data.get("phone"),
        )


class PasswordResetVerifyOTPSerializer(serializers.Serializer):
    """Step 2 — verify OTP, receive temp_token."""

    otp   = serializers.CharField(max_length=6, min_length=6)
    email = serializers.EmailField(required=False)
    phone = serializers.CharField(required=False)

    def validate(self, attrs):
        validate_email_or_phone_exist(attrs)
        return attrs

    def verify_otp(self) -> dict:
        return services.verify_email_or_phone_otp(
            otp=self.validated_data["otp"],
            email=self.validated_data.get("email"),
            phone=self.validated_data.get("phone"),
        )


class PasswordResetSerializer(serializers.Serializer):
    """Step 3 — consume temp_token and set new password."""

    token            = serializers.CharField(required=True)
    password         = serializers.CharField(write_only=True)
    confirm_password = serializers.CharField(write_only=True)
    email            = serializers.EmailField(required=False)
    phone            = serializers.CharField(required=False)

    def validate(self, attrs):
        validate_email_or_phone_exist(attrs)
        if attrs["password"] != attrs["confirm_password"]:
            raise CustomValidationError({"message": "Passwords do not match."})
        return attrs

    def reset_password(self) -> dict:
        return services.reset_password(
            token=self.validated_data["token"],
            new_password=self.validated_data["password"],
            email=self.validated_data.get("email"),
            phone=self.validated_data.get("phone"),
        )


class UpdatePasswordSerializer(serializers.Serializer):
    """Change password for an authenticated user (requires current password)."""

    current_password     = serializers.CharField(write_only=True)
    new_password         = serializers.CharField(write_only=True)
    confirm_new_password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        user = self.context["request"].user

        if not user.check_password(attrs["current_password"]):
            raise CustomValidationError({"message": "Current password is incorrect."})

        if attrs["new_password"] != attrs["confirm_new_password"]:
            raise CustomValidationError({"message": "New passwords do not match."})

        if user.check_password(attrs["new_password"]):
            raise CustomValidationError(
                {"message": "New password must be different from current password."}
            )

        return attrs

    def update_password(self) -> dict:
        return services.update_user_password(
            self.context["request"].user,
            self.validated_data["new_password"],
        )
