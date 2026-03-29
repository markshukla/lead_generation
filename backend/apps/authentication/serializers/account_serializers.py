"""
Account Deletion Serializers
============================
Covers:
  - DeleteAccountSerializer           → simple soft-delete (no extra auth)
  - DeleteAccountReasonSerializer     → submit deletion reason
  - DeleteAccountPhonePasswordSerializer → confirm via phone + password
  - DeleteAccountEmailGoogleSerializer   → confirm via email+password or Google token
"""

from rest_framework import serializers

from apps.authentication import services
from core.validations import CustomValidationError


class DeleteAccountSerializer(serializers.Serializer):
    """Simple soft-delete — no additional verification needed."""

    def delete_account(self) -> dict:
        return services.delete_user_account(self.context["request"].user)


class DeleteAccountReasonSerializer(serializers.Serializer):
    """
    Record why the user is deleting their account.

    Submitted before the actual deletion confirmation so product teams
    can analyse churn reasons.
    """

    REASON_CHOICES = [
        ("no_longer_need",    "No longer need the service"),
        ("privacy_concerns",  "Privacy concerns"),
        ("found_alternative", "Found a better alternative"),
        ("too_complicated",   "Too complicated to use"),
        ("poor_performance",  "Poor performance"),
        ("lack_of_features",  "Lack of features"),
        ("cost_concerns",     "Cost concerns"),
        ("other",             "Other"),
    ]

    reason              = serializers.ChoiceField(choices=REASON_CHOICES)
    additional_feedback = serializers.CharField(
        required=False, allow_blank=True, max_length=500
    )

    def save_reason(self) -> dict:
        return services.save_deletion_reason(
            user=self.context["request"].user,
            reason=self.validated_data["reason"],
            additional_feedback=self.validated_data.get("additional_feedback", ""),
        )


class DeleteAccountPhonePasswordSerializer(serializers.Serializer):
    """Confirm account deletion by verifying phone + password."""

    phone            = serializers.CharField()
    current_password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        user     = self.context["request"].user
        phone    = attrs.get("phone")
        password = attrs.get("current_password")

        if user.phone != phone:
            raise CustomValidationError({"message": "Phone number does not match your account."})

        if not user.check_password(password):
            raise CustomValidationError({"message": "Current password is incorrect."})

        return attrs

    def delete_account_with_phone_password(self) -> dict:
        return services.delete_account_with_phone_password(self.context["request"].user)


class DeleteAccountEmailGoogleSerializer(serializers.Serializer):
    """
    Confirm account deletion via:
      - ``email_password`` — user provides email + password
      - ``google``         — user provides a Google OAuth token

    Credential validation is performed here; deletion is delegated to the service.
    """

    VERIFICATION_METHOD_CHOICES = [
        ("google",         "Google"),
        ("email_password", "Email with Password"),
    ]

    verification_method = serializers.ChoiceField(choices=VERIFICATION_METHOD_CHOICES)
    google_token        = serializers.CharField(required=False)
    email               = serializers.EmailField(required=False)
    current_password    = serializers.CharField(required=False, write_only=True)

    def validate(self, attrs):
        user   = self.context["request"].user
        method = attrs.get("verification_method")

        if method == "google":
            if not attrs.get("google_token"):
                raise CustomValidationError(
                    {"message": "google_token is required for Google verification."}
                )

        elif method == "email_password":
            email    = attrs.get("email")
            password = attrs.get("current_password")

            if not email or not password:
                raise CustomValidationError(
                    {"message": "email and current_password are required for email verification."}
                )
            if user.email != email:
                raise CustomValidationError({"message": "Email does not match your account."})
            if not user.check_password(password):
                raise CustomValidationError({"message": "Current password is incorrect."})

        return attrs

    def delete_account_with_email_google(self) -> dict:
        return services.delete_account_with_email_google(
            user=self.context["request"].user,
            method=self.validated_data["verification_method"],
            google_token=self.validated_data.get("google_token"),
        )
