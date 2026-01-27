from django.contrib.auth import get_user_model
from rest_framework import serializers
from leads.models import Lead

User = get_user_model()


class LeadOwnerSerializer(serializers.ModelSerializer):
    """Minimal owner representation (safe for API)."""
    class Meta:
        model = User
        fields = ("id", "username", "email")


class LeadListSerializer(serializers.ModelSerializer):
    """Lightweight serializer for list screens."""
    owner = LeadOwnerSerializer(read_only=True)

    class Meta:
        model = Lead
        fields = [
            "id",
            "first_name",
            "last_name",
            "role",
            "email",
            "phone",
            "company_name",
            "company_domain",
            "status",
            "lead_source",
            "owner",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "company_domain", "owner", "created_at", "updated_at"]


class LeadDetailSerializer(serializers.ModelSerializer):
    """Full serializer for detail screen."""
    owner = LeadOwnerSerializer(read_only=True)

    class Meta:
        model = Lead
        fields = "__all__"
        read_only_fields = ["id", "company_domain", "owner", "created_at", "updated_at"]


class LeadCreateUpdateSerializer(serializers.ModelSerializer):
    """
    Write serializer for create/update.
    - Sets company_domain automatically from email.
    - Lowercases and trims email.
    """
    class Meta:
        model = Lead
        fields = [
            "first_name",
            "last_name",
            "role",
            "email",
            "phone",
            "company_name",
            "industry",
            "address",
            "city",
            "country",
            "timezone",
            "lead_source",
            "status",
            "referred_through",
            "notes",
        ]

    def validate_email(self, value: str) -> str:
        email = (value or "").strip().lower()

        qs = Lead.objects.filter(email__iexact=email)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)

        if qs.exists():
            raise serializers.ValidationError("A lead with this email already exists.")

        return email

    def validate(self, attrs):
        # Derive company_domain from email
        email = attrs.get("email") or getattr(self.instance, "email", None)
        if email and "@" in email:
            attrs["company_domain"] = email.split("@", 1)[1].lower()
        return attrs

    def create(self, validated_data):
        # owner should be set from viewset: serializer.save(owner=request.user)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        return super().update(instance, validated_data)
