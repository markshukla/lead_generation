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
from apps.candidates.services.resume_parser import ResumeParseError
from core.phone_validation import INVALID_PHONE_MESSAGE
from core.resume_upload import validate_resume_upload_file
from core.s3_helper import build_private_file_url
from core.serializers import (
    LenientJSONObjectField,
    LenientListField,
    LenientUploadedFileField,
    UserMiniSerializer,
)


class BenchPoolCandidateListSerializer(serializers.ModelSerializer):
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

    def get_resume(self, obj):
        return build_private_file_url(obj.resume, request=self.context.get("request"))

    def get_offer_letter(self, obj):
        return build_private_file_url(obj.offer_letter, request=self.context.get("request"))


class BenchPoolCandidateDetailSerializer(serializers.ModelSerializer):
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

    def get_resume(self, obj):
        return build_private_file_url(obj.resume, request=self.context.get("request"))

    def get_offer_letter(self, obj):
        return build_private_file_url(obj.offer_letter, request=self.context.get("request"))


class BenchPoolCandidateCreateUpdateSerializer(serializers.ModelSerializer):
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
        help_text="Optional national or international phone number. Example: +919876543210",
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

    def validate_full_name(self, value: str) -> str:
        try:
            return candidate_validation.validate_full_name(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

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

    def validate_resume(self, value):
        if value in (None, ""):
            return value
        try:
            return validate_resume_upload_file(value, allow_empty=True)
        except ResumeParseError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_offer_letter(self, value):
        if value in (None, ""):
            return value
        try:
            return validate_resume_upload_file(value, allow_empty=True)
        except ResumeParseError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_phone(self, value):
        try:
            return candidate_validation.validate_phone_optional(value)
        except ValueError as exc:
            raise serializers.ValidationError(INVALID_PHONE_MESSAGE) from exc

    def validate_linkedin_url(self, value):
        if value in (None, ""):
            return None
        try:
            return candidate_validation.normalize_optional_http_url(value)
        except ValueError:
            raise serializers.ValidationError(
                "Enter a valid LinkedIn URL (e.g. https://…), or leave blank."
            ) from None

    def validate_github_url(self, value):
        if value in (None, ""):
            return None
        try:
            return candidate_validation.normalize_optional_http_url(value)
        except ValueError:
            raise serializers.ValidationError(
                "Enter a valid GitHub URL (e.g. https://…), or leave blank."
            ) from None

    def validate_portfolio_url(self, value):
        if value in (None, ""):
            return None
        try:
            return candidate_validation.normalize_optional_http_url(value)
        except ValueError:
            raise serializers.ValidationError(
                "Enter a valid portfolio URL (e.g. https://…), or leave blank."
            ) from None

    def validate_years_of_experience(self, value):
        try:
            return candidate_validation.validate_years_of_experience_optional(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_bulk_import_state(self, value):
        if value in (None, ""):
            return BulkImportState.NA
        allowed = {c.value for c in BulkImportState}
        if value not in allowed:
            raise serializers.ValidationError(f"Must be one of: {sorted(allowed)}")
        return value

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
