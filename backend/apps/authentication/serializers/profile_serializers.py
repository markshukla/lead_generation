"""
Profile Serializers
===================
Covers:
  - PersonalInfoSerializer   → GET / PATCH user profile
  - ProfileUpdateSerializer  → alias for backward compat
  - UserSerializer           → compact user representation (used in login responses)
  - SessionSerializer        → login session list
  - UpdateNameSerializer     → PATCH user's display name
  - UpdateProfilePictureSerializer → PATCH profile picture
"""

from rest_framework import serializers

from apps.authentication.helpers import handle_file_field_update
from apps.authentication.models import Session, User
from apps.authentication.role_display import resolve_membership_role_name
from apps.companies import selectors as company_selectors
from apps.companies.login_payload import (
    build_client_organizations_payload,
    build_companies_login_payload,
)


# ---------------------------------------------------------------------------
# Main Profile Serializer
# ---------------------------------------------------------------------------

class PersonalInfoSerializer(serializers.ModelSerializer):
    """
    Full profile read and update.

    id / email / phone are read-only; name + pictures are updatable.
    """
    role = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id", "email", "phone",
            "first_name", "last_name",
            "profile_picture", "designation", "role"
        ]
        extra_kwargs = {
            "id":              {"read_only": True},
            "email":           {"read_only": True},
            "phone":           {"read_only": True},
            "first_name":      {"required": False, "allow_blank": True},
            "last_name":       {"required": False, "allow_blank": True},
            "profile_picture": {"required": False, "allow_null": True},
            "designation":     {"required": False, "allow_null": True},
        }

    def to_internal_value(self, data):
        data = data.copy()
        if "profile_picture" in data:
            val = data.get("profile_picture")
            if val is not None:
                cleaned = str(val).strip("\"'")
                if cleaned.lower() in ("null", "none", ""):
                    data["profile_picture"] = None
        return super().to_internal_value(data)

    def update(self, instance, validated_data):
        handle_file_field_update(instance, "profile_picture", validated_data)
        validated_data.pop("profile_picture", None)
        instance = super().update(instance, validated_data)
        instance.save()
        return instance

    def _get_active_memberships(self, instance):
        """Single query for all active company memberships — reused by get_role() and to_representation()."""
        if not hasattr(instance, "_cached_memberships"):
            instance._cached_memberships = list(
                company_selectors.get_active_memberships_for_user(user=instance)
            )
        return instance._cached_memberships

    def get_role(self, instance):
        request = self.context.get("request")
        company_id = request.headers.get("X-Company-Id") if request else None
        membership_role = resolve_membership_role_name(user=instance, company_id=company_id)
        if membership_role:
            return membership_role
        return instance.designation or None

    def to_representation(self, instance):
        data    = super().to_representation(instance)
        request = self.context.get("request")

        data["email"] = instance.email if instance.email and instance.email.strip() else None
        data["phone"] = instance.phone if instance.phone and instance.phone.strip() else None

        if data.get("first_name") == "":
            data["first_name"] = None
        if data.get("last_name") == "":
            data["last_name"] = None

        if instance.profile_picture:
            data["profile_picture"] = (
                request.build_absolute_uri(instance.profile_picture.url)
                if request else instance.profile_picture.url
            )
        else:
            data["profile_picture"] = None

        data["account_kind"] = instance.account_kind
        data["client_organizations"] = build_client_organizations_payload(user=instance)
        data["companies"] = build_companies_login_payload(user=instance)
        data["is_superuser"] = instance.is_superuser
        data["is_staff"] = instance.is_staff
        data["legacy_user_role"] = instance.role or None

        return data


# Alias — keeps existing imports working.
class ProfileUpdateSerializer(PersonalInfoSerializer):
    """Backward-compat alias for PersonalInfoSerializer."""
    pass


# ---------------------------------------------------------------------------
# Compact User Representation (used in login responses, etc.)
# ---------------------------------------------------------------------------

class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model  = User
        fields = ["id", "email", "phone", "first_name", "last_name", "profile_picture"]

    def to_representation(self, instance):
        data    = super().to_representation(instance)
        request = self.context.get("request")

        # Surface only the primary contact identifier.
        if instance.email and instance.email.strip():
            data.pop("phone", None)
        elif instance.phone and instance.phone.strip():
            data.pop("email", None)

        if instance.profile_picture:
            data["profile_picture"] = (
                request.build_absolute_uri(instance.profile_picture.url)
                if request else instance.profile_picture.url
            )
        else:
            data["profile_picture"] = None

        return data


# ---------------------------------------------------------------------------
# Session
# ---------------------------------------------------------------------------

class SessionSerializer(serializers.ModelSerializer):
    class Meta:
        model  = Session
        fields = [
            "id", "start_time", "end_time",
            "remote_address", "login_method",
            "browser_info", "ip_address", "os_info",
            "timezone", "location", "device_id",
        ]


# ---------------------------------------------------------------------------
# Name Update
# ---------------------------------------------------------------------------

class UpdateNameSerializer(serializers.Serializer):
    first_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    last_name  = serializers.CharField(max_length=150, required=False, allow_blank=True)

    def validate(self, attrs):
        from core.validations import CustomValidationError
        if not attrs.get("first_name") and not attrs.get("last_name"):
            raise CustomValidationError(
                {"message": "At least first_name or last_name must be provided."}
            )
        return attrs


# ---------------------------------------------------------------------------
# Profile Picture Update
# ---------------------------------------------------------------------------

class UpdateProfilePictureSerializer(serializers.Serializer):
    profile_picture = serializers.ImageField(required=False, allow_null=True)
