"""
OTP Serializers
===============
Covers:
  - EmailVerifySerializer  → send OTP to email
  - PhoneVerifySerializer  → send OTP to phone
  - OTPVerifySerializer    → verify OTP (email or phone)
"""

from rest_framework import serializers

from apps.authentication import services
from apps.authentication.helpers import validate_email_or_phone_exist


class EmailVerifySerializer(serializers.Serializer):
    email = serializers.EmailField()

    def generate_otp(self) -> dict:
        return services.generate_email_otp(self.validated_data["email"])


class PhoneVerifySerializer(serializers.Serializer):
    phone = serializers.CharField()

    def generate_otp(self) -> dict:
        return services.generate_phone_otp(self.validated_data["phone"])


class OTPVerifySerializer(serializers.Serializer):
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
