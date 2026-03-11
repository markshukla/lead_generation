"""
Candidate Serializers
=====================
Three-tier serializer strategy:
  - CandidateListSerializer     → lightweight list view (no heavy fields)
  - CandidateDetailSerializer   → full read-only representation
  - CandidateCreateUpdateSerializer → write serializer with validation
"""

from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.candidates.models import Candidate

User = get_user_model()


# ---------------------------------------------------------------------------
# Nested helpers
# ---------------------------------------------------------------------------

class CandidateOwnerSerializer(serializers.ModelSerializer):
    """
    Minimal user payload for the 'user' (recruiter) field.
    Only exposes non-sensitive identifiers.
    """

    class Meta:
        model  = User
        fields = ("id", "first_name", "last_name", "email")


# ---------------------------------------------------------------------------
# Read serializers
# ---------------------------------------------------------------------------

class CandidateListSerializer(serializers.ModelSerializer):
    """
    Lightweight serializer for list views.
    Omits large text / file fields to keep response fast.
    """

    user = CandidateOwnerSerializer(read_only=True)

    job_applied_for = serializers.CharField(source="designation_applied_for", read_only=True)
    date_applied = serializers.DateTimeField(source="created_at", read_only=True)
    linkedin_profile = serializers.URLField(source="linkedin_url", read_only=True)
    interviews_count = serializers.SerializerMethodField()
    interview_schedule = serializers.SerializerMethodField()

    class Meta:
        model  = Candidate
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
            "user",
            "years_of_experience",
            "job_applied_for",
            "date_applied",
            "linkedin_profile",
            "interviews_count",
            "interview_schedule",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def get_interviews_count(self, obj):
        return getattr(obj, "calendar_events_count", obj.calendar_events.count())

    def get_interview_schedule(self, obj):
        events = obj.calendar_events.all()
        if events:
            event = events[0]
            if event.start_at:
                return event.start_at.strftime("%I:%M %p - %b %d, %Y")
        return None


class CandidateDetailSerializer(serializers.ModelSerializer):
    """
    Full read-only representation of a candidate including all fields.
    """

    user                = CandidateOwnerSerializer(read_only=True)
    linkedin_raw_data_id = serializers.IntegerField(
        source="linkedin_raw_data.id", read_only=True, allow_null=True
    )
    secondary_emails = serializers.ListField(
        child=serializers.EmailField(), required=False, allow_empty=True
    )
    skills = serializers.ListField(
        child=serializers.CharField(max_length=100), required=False, allow_empty=True
    )
    tags = serializers.ListField(
        child=serializers.CharField(max_length=100), required=False, allow_empty=True
    )

    class Meta:
        model            = Candidate
        fields           = "__all__"
        read_only_fields = ["id", "created_at", "updated_at"]


# ---------------------------------------------------------------------------
# Write serializer
# ---------------------------------------------------------------------------

class CandidateCreateUpdateSerializer(serializers.ModelSerializer):
    """
    Write serializer used for POST, PUT, and PATCH.

    Handles:
      - ArrayField inputs as JSON lists
      - Email uniqueness check among active candidates only
      - Cross-field validation (dedup secondary emails, non-negative numerics)
    """

    secondary_emails = serializers.ListField(
        child=serializers.EmailField(),
        required=False,
        allow_empty=True,
    )
    skills = serializers.ListField(
        child=serializers.CharField(max_length=100),
        required=False,
        allow_empty=True,
    )
    tags = serializers.ListField(
        child=serializers.CharField(max_length=100),
        required=False,
        allow_empty=True,
    )
    resume       = serializers.FileField(required=False, allow_null=True)
    offer_letter = serializers.FileField(required=False, allow_null=True)

    class Meta:
        model  = Candidate
        fields = [
            "primary_email", "secondary_emails",
            "full_name", "phone",
            "current_location", "preferred_location",
            "current_title", "current_company",
            "current_designation", "designation_applied_for",
            "linkedin_url", "github_url", "portfolio_url",
            "status", "source",
            "skills", "tags",
            "notes",
            "resume", "offer_letter",
            "notice_period",
            "expected_ctc", "current_ctc",
            "years_of_experience",
        ]
        extra_kwargs = {
            "primary_email": {
                "validators": [],
            }
        }

    # ------------------------------------------------------------------
    # Field-level validation
    # ------------------------------------------------------------------

    def validate_primary_email(self, value: str) -> str:
        """
        Enforce uniqueness only among ACTIVE candidates.
        Duplicate emails are allowed if the previous record was soft-deleted.
        """
        email = (value or "").strip().lower()
        qs    = Candidate.objects.filter(primary_email__iexact=email)

        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)

        if qs.exists():
            raise serializers.ValidationError(
                "An active candidate with this email already exists."
            )

        return email

    def validate_years_of_experience(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError("Years of experience cannot be negative.")
        return value

    def validate_expected_ctc(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError("Expected CTC cannot be negative.")
        return value

    def validate_current_ctc(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError("Current CTC cannot be negative.")
        return value

    # ------------------------------------------------------------------
    # Cross-field validation
    # ------------------------------------------------------------------

    def validate(self, attrs):
        primary   = (
            attrs.get("primary_email")
            or getattr(self.instance, "primary_email", "")
            or ""
        ).strip().lower()

        secondary = attrs.get("secondary_emails")
        if secondary is not None:
            cleaned, seen = [], set()
            for email in secondary:
                e = (email or "").strip().lower()
                if e and e != primary and e not in seen:
                    seen.add(e)
                    cleaned.append(e)
            attrs["secondary_emails"] = cleaned

        return attrs
