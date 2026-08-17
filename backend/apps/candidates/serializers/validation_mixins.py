"""
Shared DRF field validators for candidate-profile write serializers.
"""

from __future__ import annotations

from rest_framework import serializers

from apps.candidates import candidate_validation
from apps.candidates.services.resume_parser import ResumeParseError
from core.phone_validation import INVALID_PHONE_MESSAGE
from core.resume_upload import validate_resume_upload_file


class CandidateProfileWriteValidationMixin:
    """Field validators shared by Candidates and Bench Pool create/update serializers."""

    def validate_full_name(self, value: str) -> str:
        try:
            return candidate_validation.validate_full_name(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_phone(self, value):
        try:
            return candidate_validation.validate_phone_optional(value)
        except ValueError as exc:
            raise serializers.ValidationError(INVALID_PHONE_MESSAGE) from exc

    def validate_linkedin_url(self, value):
        return self._validate_optional_profile_url(value, "LinkedIn")

    def validate_github_url(self, value):
        return self._validate_optional_profile_url(value, "GitHub")

    def validate_portfolio_url(self, value):
        return self._validate_optional_profile_url(value, "portfolio")

    @staticmethod
    def _validate_optional_profile_url(value, site_label: str):
        if value in (None, ""):
            return None
        try:
            return candidate_validation.normalize_optional_http_url(value)
        except ValueError:
            raise serializers.ValidationError(
                f"Enter a valid {site_label} URL (e.g. https://…), or leave blank."
            ) from None

    def validate_years_of_experience(self, value):
        try:
            return candidate_validation.validate_years_of_experience_optional(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_expected_joining(self, value):
        try:
            return candidate_validation.validate_expected_joining_optional(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_resume(self, value):
        if value in (None, ""):
            return value
        try:
            return validate_resume_upload_file(value, allow_empty=True)
        except ResumeParseError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_offer_letter(self, value):
        return self.validate_resume(value)
