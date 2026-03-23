"""
Contact Update Serializers
==========================
3-step flow to change a user's email or phone:
  Step 1 — UpdateContactRequestSerializer  → send OTP to new contact
  Step 2 — UpdateContactVerifySerializer   → verify OTP, get temp_token
  Step 3 — UpdateContactWithTokenSerializer → consume token, apply change

Legacy aliases preserved for backward compatibility.
"""

from rest_framework import serializers

from apps.authentication import selectors as auth_selectors
from apps.authentication import services
from apps.authentication.helpers import validate_email_or_phone_exist
from core.validations import CustomValidationError


# ---------------------------------------------------------------------------
# Step 1 — Request OTP
# ---------------------------------------------------------------------------

class UpdateContactRequestSerializer(serializers.Serializer):
    """Send OTP to the new email or phone address the user wants to change to."""

    email = serializers.EmailField(required=False)
    phone = serializers.CharField(required=False)

    def validate(self, attrs):
        validate_email_or_phone_exist(attrs)

        user  = self.context["request"].user
        email = attrs.get("email")
        phone = attrs.get("phone")

        if email and auth_selectors.user_email_exists(email=email, exclude_user_id=user.id):
            raise CustomValidationError({"message": "This email is already in use."})

        if phone and auth_selectors.user_phone_exists(phone=phone, exclude_user_id=user.id):
            raise CustomValidationError({"message": "This phone number is already in use."})

        return attrs

    def send_otp(self) -> dict:
        email = self.validated_data.get("email")
        phone = self.validated_data.get("phone")
        if email:
            return services.generate_email_otp(email)
        return services.generate_phone_otp(phone)


# Legacy alias.
class UpdateEmailRequestSerializer(UpdateContactRequestSerializer):
    """Backward-compat alias — use UpdateContactRequestSerializer."""
    pass


# ---------------------------------------------------------------------------
# Step 2 — Verify OTP → get temp_token
# ---------------------------------------------------------------------------

class UpdateContactVerifySerializer(serializers.Serializer):
    email = serializers.EmailField(required=False)
    phone = serializers.CharField(required=False)
    otp   = serializers.CharField(max_length=6, min_length=6)

    def validate(self, attrs):
        validate_email_or_phone_exist(attrs)

        user  = self.context["request"].user
        email = attrs.get("email")
        phone = attrs.get("phone")

        if email and auth_selectors.user_email_exists(email=email, exclude_user_id=user.id):
            raise CustomValidationError({"message": "This email is already in use."})

        if phone and auth_selectors.user_phone_exists(phone=phone, exclude_user_id=user.id):
            raise CustomValidationError({"message": "This phone number is already in use."})

        return attrs

    def verify_otp_and_get_token(self) -> dict:
        return services.verify_email_or_phone_otp(
            otp=self.validated_data["otp"],
            email=self.validated_data.get("email"),
            phone=self.validated_data.get("phone"),
        )


# Legacy alias.
class UpdateEmailVerifySerializer(UpdateContactVerifySerializer):
    """Backward-compat alias — use UpdateContactVerifySerializer."""
    pass


# ---------------------------------------------------------------------------
# Step 3 — Apply change with token
# ---------------------------------------------------------------------------

class UpdateContactWithTokenSerializer(serializers.Serializer):
    """
    Consume the temp_token and update the user's email or phone.

    Accepts either ``new_email`` / ``new_phone`` directly, or falls back to
    ``email`` / ``phone`` for clients that haven't migrated to the new names.
    """

    token     = serializers.CharField(help_text="Temp token from OTP verification step.")
    new_email = serializers.EmailField(required=False)
    new_phone = serializers.CharField(required=False)

    def to_internal_value(self, data):
        data = data.copy()
        # Accept legacy field names as aliases.
        if "email" in data and "new_email" not in data:
            data["new_email"] = data["email"]
        if "phone" in data and "new_phone" not in data:
            data["new_phone"] = data["phone"]
        return super().to_internal_value(data)

    def validate(self, attrs):
        user      = self.context["request"].user
        new_email = attrs.get("new_email")
        new_phone = attrs.get("new_phone")

        if not new_email and not new_phone:
            raise CustomValidationError({"message": "Either new_email or new_phone is required."})

        if new_email and auth_selectors.user_email_exists(email=new_email, exclude_user_id=user.id):
            raise CustomValidationError({"message": "This email is already in use by another user."})

        if new_phone and auth_selectors.user_phone_exists(phone=new_phone, exclude_user_id=user.id):
            raise CustomValidationError({"message": "This phone number is already in use by another user."})

        return attrs

    def update_contact_with_token(self) -> dict:
        user  = self.context["request"].user
        token = self.validated_data["token"]

        if self.validated_data.get("new_email"):
            return services.update_email_with_token(user, token, self.validated_data["new_email"])

        return services.update_phone_with_token(user, token, self.validated_data["new_phone"])


# Legacy alias — single-field email update only.
class UpdateProfileWithTokenSerializer(serializers.Serializer):
    """
    Backward-compat serializer for updating email via token.
    Use UpdateContactWithTokenSerializer for new code.
    """

    token     = serializers.CharField()
    new_email = serializers.EmailField()

    def to_internal_value(self, data):
        data = data.copy()
        if "email" in data and "new_email" not in data:
            data["new_email"] = data["email"]
        return super().to_internal_value(data)

    def validate_new_email(self, value):
        user = self.context["request"].user
        if auth_selectors.user_email_exists(email=value, exclude_user_id=user.id):
            raise CustomValidationError({"message": "This email is already in use by another user."})
        return value

    def update_email_with_token(self) -> dict:
        return services.update_email_with_token(
            user=self.context["request"].user,
            token=self.validated_data["token"],
            new_email=self.validated_data["new_email"],
        )
