"""
Lead Serializers
================
Three-tier strategy:
  - LeadListSerializer       → lightweight list view
  - LeadDetailSerializer     → full read-only
  - LeadCreateUpdateSerializer → write with email validation + domain derivation
"""

from rest_framework import serializers

from apps.leads.models import Client
from core.phone_validation import validate_phone_optional
from apps.leads import selectors as lead_selectors
from core.serializers import OptionalPhoneField, UserMiniSerializer


class LeadListSerializer(serializers.ModelSerializer):
    """Lightweight serializer for list screens."""

    owner = UserMiniSerializer(read_only=True)

    class Meta:
        model  = Client
        fields = [
            "id", "first_name", "last_name", "role",
            "email", "phone",
            "company_name", "company_domain",
            "status", "lead_source",
            "owner", "report_to", "created_at", "updated_at",
        ]
        read_only_fields = ["id", "company_domain", "owner", "created_at", "updated_at"]


class LeadDetailSerializer(serializers.ModelSerializer):
    """Full serializer for detail/retrieve screen."""

    owner = UserMiniSerializer(read_only=True)

    class Meta:
        model            = Client
        fields           = "__all__"
        read_only_fields = ["id", "company_domain", "owner", "created_at", "updated_at"]


class LeadCreateUpdateSerializer(serializers.ModelSerializer):
    """
    Write serializer:
      - Validates email uniqueness among active leads
      - Derives company_domain automatically from email
      - Owner must be injected from the view: serializer.save(owner=request.user)
    """

    phone = OptionalPhoneField()

    class Meta:
        model  = Client
        fields = [
            "id",
            "first_name", "last_name", "role",
            "email", "phone",
            "company_name", "industry",
            "address", "city", "country", "timezone",
            "lead_source", "status", "referred_through", "notes", "report_to",
        ]
        read_only_fields = ["id"]

    def validate_email(self, value: str) -> str:
        email = (value or "").strip().lower()
        exclude_pk = self.instance.pk if self.instance else None
        if lead_selectors.lead_email_exists(email=email, exclude_pk=exclude_pk):
            raise serializers.ValidationError("A client with this email already exists.")
        return email

    def validate_phone(self, value: str | None) -> str | None:
        try:
            return validate_phone_optional(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate(self, attrs):
        email = attrs.get("email") or getattr(self.instance, "email", None)
        if email and "@" in email:
            attrs["company_domain"] = email.split("@", 1)[1].lower()
        return attrs
