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
from rest_framework.response import Response

from apps.authentication.helpers import handle_file_field_update
from apps.authentication.models import Session, User
from apps.companies.models.company_member_model import CompanyMember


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
                CompanyMember.objects.filter(
                    user=instance,
                    is_active=True,
                    company__is_active=True,
                ).select_related("company", "role")
            )
        return instance._cached_memberships

    def get_role(self, instance):
        members = self._get_active_memberships(instance)
        if members and members[0].role:
            return members[0].role.name
        return instance.role or instance.designation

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

        members = self._get_active_memberships(instance)
        data["companies"] = [
            {
                "id": str(m.company.id),
                "name": m.company.name,
                "domain": m.company.domain,
                "role": m.role.name if m.role else None,
            }
            for m in members
        ]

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

    def update_name(self) -> Response:
        user    = self.context["request"].user
        request = self.context["request"]

        first_name = self.validated_data.get("first_name")
        last_name  = self.validated_data.get("last_name")

        if first_name is not None:
            user.first_name = first_name
        if last_name is not None:
            user.last_name = last_name

        user.save()

        profile_picture_url = None
        if getattr(user, "profile_picture", None):
            profile_picture_url = request.build_absolute_uri(user.profile_picture.url)

        return Response({
            "success": True,
            "data": {
                "message": "Name updated successfully.",
                "user": {
                    "id":              user.id,
                    "first_name":      user.first_name,
                    "last_name":       user.last_name,
                    "email":           user.email if user.email and user.email.strip() else None,
                    "phone":           user.phone if user.phone and user.phone.strip() else None,
                    "profile_picture": profile_picture_url,
                },
            },
        })


# ---------------------------------------------------------------------------
# Profile Picture Update
# ---------------------------------------------------------------------------

class UpdateProfilePictureSerializer(serializers.Serializer):
    profile_picture = serializers.ImageField(required=False, allow_null=True)

    def update_profile_picture(self) -> Response:
        user    = self.context["request"].user
        request = self.context["request"]

        validated = {"profile_picture": self.validated_data.get("profile_picture")}
        handle_file_field_update(user, "profile_picture", validated)
        user.save(update_fields=["profile_picture"])

        profile_picture_url = None
        if user.profile_picture:
            profile_picture_url = request.build_absolute_uri(user.profile_picture.url)

        return Response({
            "success": True,
            "data": {
                "message": "Profile picture updated successfully.",
                "user": {
                    "id":              user.id,
                    "first_name":      user.first_name,
                    "last_name":       user.last_name,
                    "email":           user.email if user.email and user.email.strip() else None,
                    "phone":           user.phone if user.phone and user.phone.strip() else None,
                    "profile_picture": profile_picture_url,
                },
            },
        })
