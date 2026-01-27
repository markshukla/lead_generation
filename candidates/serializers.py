from django.contrib.auth import get_user_model
from rest_framework import serializers

from .models import Candidate

User = get_user_model()


class CandidateOwnerSerializer(serializers.ModelSerializer):
    """
    Minimal user representation for the 'owner' field to avoid 
    exposing sensitive user data.
    """
    class Meta:
        model = User
        fields = ("id", "username", "email")


class CandidateListSerializer(serializers.ModelSerializer):
    """
    Lightweight serializer for list views (no heavy fields like notes/resume).
    """
    owner = CandidateOwnerSerializer(read_only=True)

    class Meta:
        model = Candidate
        fields = [
            "id",
            "full_name",
            "primary_email",
            "phone",
            "current_title",
            "current_company",
            "current_location",
            "status",
            "source",
            "owner",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ['created_at', 'updated_at']


class CandidateDetailSerializer(serializers.ModelSerializer):
    """
    Full read-only representation of a candidate including all fields.
    """
    owner = CandidateOwnerSerializer(read_only=True)
    linkedin_raw_data_id = serializers.IntegerField(source="linkedin_raw_data.id", read_only=True)
    secondary_emails = serializers.ListField(child=serializers.EmailField(), required=False, allow_empty=True)
    skills = serializers.ListField(child=serializers.CharField(max_length=50), required=False, allow_empty=True)
    tags = serializers.ListField(child=serializers.CharField(max_length=50), required=False, allow_empty=True)

    class Meta:
        model = Candidate
        fields = "__all__"
        read_only_fields = ['created_at', 'updated_at']


class CandidateCreateUpdateSerializer(serializers.ModelSerializer):
    """
    Write serializer handling validation and ArrayField inputs.
    """
    # Use ListField for ArrayFields so the API expects generic JSON lists
    secondary_emails = serializers.ListField(
        child=serializers.EmailField(),
        required=False,
        allow_empty=True,
    )
    skills = serializers.ListField(
        child=serializers.CharField(max_length=50),
        required=False,
        allow_empty=True,
    )
    tags = serializers.ListField(
        child=serializers.CharField(max_length=50),
        required=False,
        allow_empty=True,
    )

    resume = serializers.FileField(required=False, allow_null=True)
    offer_letter = serializers.FileField(required=False, allow_null=True)

    class Meta:
        model = Candidate
        fields = [
            "primary_email",
            "secondary_emails",
            "full_name",
            "phone",
            "current_location",
            "preferred_location",
            "current_title",
            "current_company",
            "linkedin_url",
            "github_url",
            "portfolio_url",
            "status",
            "source",
            "skills",
            "tags",
            "notes",
            "resume",
            "offer_letter",
            "notice_period",
            "expected_ctc",
            "current_ctc",
            "years_of_experience",
        ]

    def validate_primary_email(self, value: str) -> str:
        """
        Custom validation to check uniqueness only among ACTIVE candidates.
        Allows duplicate emails if the previous record was soft-deleted.
        """
        email = (value or "").strip().lower()

        # Check only active candidates (your Manager filters out deleted ones by default)
        qs = Candidate.objects.filter(primary_email__iexact=email)
        
        # Exclude self during update
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)

        if qs.exists():
            raise serializers.ValidationError("A candidate with this email already exists.")
        
        return email

    def validate(self, attrs):
        """
        Cross-field validation.
        """
        # 1. Clean secondary emails (remove duplicates, remove primary)
        primary = (attrs.get("primary_email") or getattr(self.instance, "primary_email", "") or "").strip().lower()
        secondary = attrs.get("secondary_emails", None)

        if secondary is not None:
            cleaned = []
            seen = set()
            for e in secondary:
                e_clean = (e or "").strip().lower()
                if e_clean and e_clean != primary and e_clean not in seen:
                    seen.add(e_clean)
                    cleaned.append(e_clean)
            attrs["secondary_emails"] = cleaned

        # 2. Validate numeric fields sanity
        for field in ["expected_ctc", "current_ctc", "years_of_experience"]:
            val = attrs.get(field)
            if val is not None and val < 0:
                raise serializers.ValidationError({field: "Value cannot be negative."})

        return attrs

    def create(self, validated_data):
        return super().create(validated_data)
