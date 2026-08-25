"""
Bench Pool Candidate Serializers
================================
Three-tier strategy aligned with the Candidates module.
"""

from __future__ import annotations

from rest_framework import serializers

from apps.benchpool import selectors as benchpool_selectors
from apps.benchpool.choices import BulkImportState
from apps.benchpool.models import BenchPoolCandidate
from apps.candidates import candidate_validation
from apps.candidates.serializers.validation_mixins import CandidateProfileWriteValidationMixin
from core.serializers import (
    LenientJSONObjectField,
    LenientListField,
    LenientUploadedFileField,
    PrivateFileUrlSerializerMixin,
    UserMiniSerializer,
)
from master.services.location_normalizer import coerce_location_field


class BenchPoolCandidateListSerializer(PrivateFileUrlSerializerMixin, serializers.ModelSerializer):
    user = UserMiniSerializer(read_only=True)
    resume = serializers.SerializerMethodField()
    offer_letter = serializers.SerializerMethodField()

    class Meta:
        model = BenchPoolCandidate
        fields = [
            "id",
            "full_name",
            "primary_email",
            "phone",
            "current_title",
            "current_company",
            "current_designation",
            "current_location",
            "preferred_location",
            "industry_designation",
            "status",
            "source",
            "user",
            "years_of_experience",
            "skills",
            "tags",
            "notice_period",
            "current_ctc",
            "expected_ctc",
            "expected_joining",
            "resume",
            "offer_letter",
            "bulk_import_state",
            "additional_information",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]


class BenchPoolCandidateDetailSerializer(PrivateFileUrlSerializerMixin, serializers.ModelSerializer):
    user = UserMiniSerializer(read_only=True)
    linkedin_raw_data_id = serializers.IntegerField(
        source="linkedin_raw_data.id",
        read_only=True,
        allow_null=True,
    )
    resume = serializers.SerializerMethodField()
    offer_letter = serializers.SerializerMethodField()
    secondary_emails = LenientListField(
        child=serializers.EmailField(),
    )
    skills = LenientListField(
        child=serializers.CharField(max_length=100),
    )
    tags = LenientListField(
        child=serializers.CharField(max_length=100),
    )

    class Meta:
        model = BenchPoolCandidate
        fields = "__all__"
        read_only_fields = ["id", "created_at", "updated_at"]


class BenchPoolCandidateCreateUpdateSerializer(
    CandidateProfileWriteValidationMixin,
    serializers.ModelSerializer,
):
    secondary_emails = LenientListField(
        child=serializers.EmailField(),
    )
    skills = LenientListField(
        child=serializers.CharField(max_length=100),
    )
    tags = LenientListField(
        child=serializers.CharField(max_length=100),
    )
    resume = LenientUploadedFileField(required=False, allow_null=True)
    offer_letter = LenientUploadedFileField(required=False, allow_null=True)
    phone = serializers.CharField(
        required=False,
        allow_null=True,
        allow_blank=True,
        help_text="Optional national or international phone number. Example: +911234567890",
    )
    additional_information = LenientJSONObjectField(
        help_text='Optional JSON metadata. Example: {"remarks":"Available immediately"}',
    )

    class Meta:
        model = BenchPoolCandidate
        fields = [
            "id",
            "primary_email",
            "secondary_emails",
            "full_name",
            "phone",
            "current_location",
            "preferred_location",
            "current_title",
            "current_company",
            "current_designation",
            "designation_applied_for",
            "industry_designation",
            "linkedin_url",
            "github_url",
            "portfolio_url",
            "status",
            "source",
            "skills",
            "tags",
            "resume",
            "offer_letter",
            "notice_period",
            "expected_ctc",
            "current_ctc",
            "expected_joining",
            "years_of_experience",
            "bulk_import_state",
            "additional_information",
        ]
        extra_kwargs = {
            "id": {"read_only": True},
            "primary_email": {"validators": []},
        }

    def validate_primary_email(self, value: str) -> str:
        try:
            email = candidate_validation.validate_primary_email_format(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

        exclude_pk = self.instance.pk if self.instance else None
        if benchpool_selectors.benchpool_primary_email_exists(email=email, exclude_pk=exclude_pk):
            raise serializers.ValidationError(
                "An active bench pool record with this email already exists."
            )
        return email

    def validate_bulk_import_state(self, value):
        try:
            return candidate_validation.validate_bulk_import_state_optional(
                value,
                enum_class=BulkImportState,
                default=BulkImportState.NA,
            )
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_current_location(self, value):
        return coerce_location_field(value)

    def validate_preferred_location(self, value):
        return coerce_location_field(value)


class BenchPoolResumeDownloadSerializer(serializers.Serializer):
    candidate_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=False,
        help_text="Ordered bench pool candidate IDs to include in the ZIP.",
    )

    def validate_candidate_ids(self, value):
        if not value:
            raise serializers.ValidationError("At least one candidate id is required.")
        return value
