"""
Candidate Serializers
=====================
Three-tier serializer strategy:
  - CandidateListSerializer     → lightweight list view (no heavy fields)
  - CandidateDetailSerializer   → full read-only representation
  - CandidateCreateUpdateSerializer → write serializer with validation
"""

import re

from django.conf import settings
from rest_framework import serializers
from rest_framework.fields import empty
from apps.candidates import candidate_validation
from apps.candidates.choices import BulkImportState, CandidateJobLinkSource, CandidateJobStage
from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.candidates import selectors as candidate_selectors
from apps.companies.validators import validate_assignable_company_member
from core.s3_helper import build_private_file_url
from core.serializers import UserMiniSerializer


# ---------------------------------------------------------------------------
# Read serializers
# ---------------------------------------------------------------------------

class CandidateListSerializer(serializers.ModelSerializer):
    """
    Lightweight serializer for list views.
    Omits large text / file fields to keep response fast.
    """

    user = UserMiniSerializer(read_only=True)

    job_applied_for = serializers.CharField(source="designation_applied_for", read_only=True)
    date_applied = serializers.DateTimeField(source="created_at", read_only=True)
    linkedin_profile = serializers.URLField(source="linkedin_url", read_only=True)
    resume = serializers.SerializerMethodField()
    offer_letter = serializers.SerializerMethodField()
    interviews_count = serializers.SerializerMethodField()
    interview_schedule = serializers.SerializerMethodField()
    expected_salary = serializers.DecimalField(source="expected_ctc", max_digits=12, decimal_places=2, read_only=True)
    expected_joining_date = serializers.DateField(source="expected_joining", read_only=True)
    job_ats_score = serializers.SerializerMethodField()
    job_ats_feedback = serializers.SerializerMethodField()
    candidate_coordinator = serializers.SerializerMethodField()

    class Meta:
        model  = Candidate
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
            "job_applied_for",
            "date_applied",
            "linkedin_profile",
            "skills",
            "tags",
            "notice_period",
            "current_ctc",
            "expected_ctc",
            "expected_salary",
            "expected_joining",
            "expected_joining_date",
            "resume",
            "offer_letter",
            "interviews_count",
            "interview_schedule",
            "bulk_import_state",
            "job_ats_score",
            "job_ats_feedback",
            "candidate_coordinator",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def get_candidate_coordinator(self, obj):
        coord_id = getattr(obj, "job_link_coordinator_id", None)
        if not coord_id:
            return None
        return {
            "id": coord_id,
            "email": getattr(obj, "job_link_coordinator_email", None) or "",
            "first_name": getattr(obj, "job_link_coordinator_first_name", None) or "",
            "last_name": getattr(obj, "job_link_coordinator_last_name", None) or "",
        }

    def get_interviews_count(self, obj):
        return getattr(obj, "calendar_events_count", 0)

    def get_job_ats_score(self, obj):
        return getattr(obj, "job_ats_score", None)

    def get_job_ats_feedback(self, obj):
        return getattr(obj, "job_ats_feedback", None)

    def get_interview_schedule(self, obj):
        start_at = getattr(obj, "next_interview_start_at", None)
        if start_at:
            return start_at.strftime("%I:%M %p - %b %d, %Y")
        return None

    def get_resume(self, obj):
        return build_private_file_url(obj.resume, request=self.context.get("request"))

    def get_offer_letter(self, obj):
        return build_private_file_url(obj.offer_letter, request=self.context.get("request"))


class CandidateDetailSerializer(serializers.ModelSerializer):
    """
    Full read-only representation of a candidate including all fields.
    """

    user                = UserMiniSerializer(read_only=True)
    linkedin_raw_data_id = serializers.IntegerField(
        source="linkedin_raw_data.id", read_only=True, allow_null=True
    )
    resume = serializers.SerializerMethodField()
    offer_letter = serializers.SerializerMethodField()
    secondary_emails = serializers.ListField(
        child=serializers.EmailField(), required=False, allow_empty=True
    )
    skills = serializers.ListField(
        child=serializers.CharField(max_length=100), required=False, allow_empty=True
    )
    tags = serializers.ListField(
        child=serializers.CharField(max_length=100), required=False, allow_empty=True
    )
    linked_job_postings = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model            = Candidate
        fields           = "__all__"
        read_only_fields = ["id", "created_at", "updated_at"]

    def get_resume(self, obj):
        return build_private_file_url(obj.resume, request=self.context.get("request"))

    def get_offer_letter(self, obj):
        return build_private_file_url(obj.offer_letter, request=self.context.get("request"))

    def to_representation(self, instance):
        rep = super().to_representation(instance)
        rep["linked_job_postings"] = self.get_linked_job_postings(instance)
        return rep

    def get_linked_job_postings(self, obj):
        rows = (
            CandidateJobCorelation.objects.filter(
                candidate_id=obj.pk,
                is_active=True,
                source__in=(
                    CandidateJobLinkSource.MANUAL,
                    CandidateJobLinkSource.IMPORT,
                ),
            )
            .exclude(stage=CandidateJobStage.WITHDRAWN)
            .select_related("job_description", "job_description__lead", "candidate_coordinator")
            .order_by("job_description_id")
        )
        from apps.jobs import selectors as job_selectors

        out = []
        for row in rows:
            job = row.job_description
            lead = getattr(job, "lead", None)
            coordinator = row.candidate_coordinator
            out.append(
                {
                    "job_description_id": row.job_description_id,
                    "lead_id": row.lead_id or getattr(job, "lead_id", None),
                    "company_name": getattr(lead, "company_name", None) or "",
                    "job_title": (
                        (getattr(job, "client_job_designation", None) or "")
                        or (getattr(job, "industry_designation", None) or "")
                    ),
                    "status": getattr(job, "status", None) or "",
                    "is_archived": bool(getattr(job, "is_archived", False)),
                    "is_linkable": job_selectors.job_posting_is_linkable(job),
                    "candidate_coordinator_id": row.candidate_coordinator_id,
                    "candidate_coordinator": (
                        UserMiniSerializer(coordinator).data if coordinator else None
                    ),
                }
            )
        return out


# ---------------------------------------------------------------------------
# Write serializer
# ---------------------------------------------------------------------------

class CandidateJobLinkWriteSerializer(serializers.Serializer):
    """Structured per-job link payload (optional coordinator per row)."""

    job_description_id = serializers.IntegerField()
    candidate_coordinator_id = serializers.IntegerField(required=False, allow_null=True)

    def validate_job_description_id(self, value):
        request = self.context.get("request")
        if not request or not getattr(request, "user", None) or not request.user.is_authenticated:
            raise serializers.ValidationError("Authentication required.")
        try:
            parsed = int(value)
        except (TypeError, ValueError) as exc:
            raise serializers.ValidationError("Must be a valid integer job id.") from exc
        from apps.jobs import selectors as job_selectors

        company_id = request.headers.get("X-Company-Id")
        if job_selectors.job_qs_linkable_for_user(
            user=request.user,
            company_id=company_id,
        ).filter(pk=parsed).exists():
            return parsed

        if parsed in self.context.get("existing_recruiter_job_ids", set()):
            visible = (
                job_selectors.get_job_queryset_for_user(
                    user=request.user,
                    company_id=company_id,
                )
                .filter(pk=parsed)
                .exists()
            )
            if visible:
                return parsed

        raise serializers.ValidationError("Invalid or inaccessible job description.")

    def validate_candidate_coordinator_id(self, value):
        if value in (None, ""):
            return None
        from django.contrib.auth import get_user_model

        assignee = get_user_model().objects.filter(pk=value).first()
        if assignee is None:
            raise serializers.ValidationError("Invalid user.")
        validated = validate_assignable_company_member(
            assignee=assignee,
            request=self.context.get("request"),
            field_label="Candidate coordinator",
        )
        return validated.pk if validated else None


class LenientUploadedFileField(serializers.FileField):
    """
    Prefer the real uploaded file when multipart input contains both a text
    placeholder and a file value for the same key.

    Some clients send existing file URLs/paths alongside the new upload.
    DRF treats multipart as HTML input and can pick the string value first,
    which then raises "The submitted data was not a file". For optional file
    fields we safely ignore stray strings and only validate actual uploads.
    """

    def get_value(self, dictionary):
        if hasattr(dictionary, "getlist") and self.field_name in dictionary:
            values = dictionary.getlist(self.field_name)
            for item in reversed(values):
                if hasattr(item, "name") and hasattr(item, "size"):
                    return item
            return empty
        return super().get_value(dictionary)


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
    resume       = LenientUploadedFileField(required=False, allow_null=True)
    offer_letter = LenientUploadedFileField(required=False, allow_null=True)
    job_description_id = serializers.IntegerField(
        required=False,
        allow_null=True,
        write_only=True,
        help_text="Optional: link this candidate to a visible job after save (create/update).",
    )
    job_description_ids = serializers.ListField(
        child=serializers.IntegerField(),
        required=False,
        allow_empty=True,
        write_only=True,
        help_text="Optional: link this candidate to one or more visible jobs after save.",
    )
    candidate_job_links = CandidateJobLinkWriteSerializer(
        many=True,
        required=False,
        allow_empty=True,
        write_only=True,
        help_text=(
            "Optional structured job links with per-row candidate_coordinator_id. "
            "Takes precedence over job_description_ids when both are supplied."
        ),
    )
    shortlist_job_id = serializers.IntegerField(
        required=False,
        allow_null=True,
        write_only=True,
        help_text=(
            "When setting status to shortlisted, restore shortlist membership for this job "
            "(clears a prior withdrawn exclusion)."
        ),
    )

    class Meta:
        model  = Candidate
        fields = [
            "id",
            "primary_email", "secondary_emails",
            "full_name", "phone",
            "current_location", "preferred_location",
            "current_title", "current_company",
            "current_designation", "designation_applied_for", "industry_designation",
            "linkedin_url", "github_url", "portfolio_url",
            "status", "source",
            "skills", "tags",
            "resume", "offer_letter",
            "notice_period",
            "expected_ctc", "current_ctc",
            "expected_joining",
            "years_of_experience",
            "bulk_import_state",
            "job_description_id",
            "job_description_ids",
            "candidate_job_links",
            "shortlist_job_id",
        ]
        extra_kwargs = {
            "id": {"read_only": True},
            "primary_email": {
                "validators": [],
            }
        }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        links_field = self.fields.get("candidate_job_links")
        if links_field is not None:
            links_field.child.context["existing_recruiter_job_ids"] = self._existing_recruiter_job_ids()

    # ------------------------------------------------------------------
    # Field-level validation
    # ------------------------------------------------------------------

    def validate_full_name(self, value: str) -> str:
        try:
            return candidate_validation.validate_full_name(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_primary_email(self, value: str) -> str:
        """
        Format, then uniqueness among active candidates (soft-deleted duplicates allowed).
        """
        try:
            email = candidate_validation.validate_primary_email_format(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

        exclude_pk = self.instance.pk if self.instance else None
        if candidate_selectors.candidate_primary_email_exists(
            email=email,
            exclude_pk=exclude_pk,
        ):
            raise serializers.ValidationError(
                "An active candidate with this email already exists."
            )

        return email

    def validate_resume(self, value):
        if value in (None, ""):
            return value
        from apps.candidates.services import resume_service

        name = getattr(value, "name", "") or ""
        try:
            resume_service.validate_supported_extension(name)
            resume_service.validate_resume_upload_security(value)
        except resume_service.ResumeParseError as exc:
            raise serializers.ValidationError(str(exc)) from exc
        return value

    def validate_phone(self, value):
        try:
            return candidate_validation.validate_phone_optional(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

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

    def _existing_recruiter_job_ids(self) -> set[int]:
        if not self.instance:
            return set()
        return set(
            CandidateJobCorelation.objects.filter(
                candidate_id=self.instance.pk,
                is_active=True,
                source__in=(
                    CandidateJobLinkSource.MANUAL,
                    CandidateJobLinkSource.IMPORT,
                ),
            )
            .exclude(stage=CandidateJobStage.WITHDRAWN)
            .values_list("job_description_id", flat=True)
        )

    def _validate_visible_job_id(self, jid) -> int:
        try:
            parsed = int(jid)
        except (TypeError, ValueError) as exc:
            raise serializers.ValidationError("Must be a valid integer job id.") from exc
        request = self.context.get("request")
        if not request or not getattr(request, "user", None) or not request.user.is_authenticated:
            raise serializers.ValidationError("Authentication required.")
        from apps.jobs import selectors as job_selectors

        company_id = request.headers.get("X-Company-Id")
        if job_selectors.job_qs_linkable_for_user(
            user=request.user,
            company_id=company_id,
        ).filter(pk=parsed).exists():
            return parsed

        if parsed in self._existing_recruiter_job_ids():
            visible = (
                job_selectors.get_job_queryset_for_user(
                    user=request.user,
                    company_id=company_id,
                )
                .filter(pk=parsed)
                .exists()
            )
            if visible:
                return parsed

        raise serializers.ValidationError("Invalid or inaccessible job description.")

    def validate_job_description_id(self, value):
        if value in (None, ""):
            return None
        return self._validate_visible_job_id(value)

    def validate_candidate_job_links(self, value):
        if value in (None, ""):
            return []
        if not isinstance(value, list):
            raise serializers.ValidationError("Must be a list of job link objects.")
        seen: set[int] = set()
        validated: list[dict] = []
        for row in value:
            jid = int(row["job_description_id"])
            if jid in seen:
                continue
            seen.add(jid)
            item: dict = {"job_description_id": jid}
            if "candidate_coordinator_id" in row:
                item["candidate_coordinator_id"] = row["candidate_coordinator_id"]
            validated.append(item)
        return validated

    def validate_job_description_ids(self, value):
        if value in (None, ""):
            return []
        if isinstance(value, str):
            raw = value.strip()
            if raw.startswith("["):
                import json

                try:
                    value = json.loads(raw)
                except json.JSONDecodeError as exc:
                    raise serializers.ValidationError("Invalid job_description_ids JSON.") from exc
            else:
                value = [raw]
        elif isinstance(value, int):
            value = [value]
        elif not isinstance(value, list):
            value = [value]
        if not value:
            return []
        seen: set[int] = set()
        validated: list[int] = []
        for jid in value:
            parsed = self._validate_visible_job_id(jid)
            if parsed not in seen:
                seen.add(parsed)
                validated.append(parsed)
        return validated

    def validate_expected_ctc(self, value):
        try:
            return candidate_validation.validate_money_optional(value, "Expected CTC")
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_current_ctc(self, value):
        try:
            return candidate_validation.validate_money_optional(value, "Current CTC")
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    # ------------------------------------------------------------------
    # Cross-field validation
    # ------------------------------------------------------------------

    def validate(self, attrs):
        primary = candidate_validation.normalize_primary_email(
            attrs.get("primary_email")
            or getattr(self.instance, "primary_email", "")
            or ""
        )

        secondary = attrs.get("secondary_emails")
        if secondary is not None:
            try:
                attrs["secondary_emails"] = candidate_validation.validate_secondary_emails_list(
                    secondary,
                    primary,
                )
            except ValueError as exc:
                raise serializers.ValidationError({"secondary_emails": str(exc)}) from exc

        job_links = attrs.get("candidate_job_links")
        multi_ids = attrs.get("job_description_ids")
        single_id = attrs.get("job_description_id")

        if job_links is not None:
            attrs["candidate_job_links"] = job_links
            attrs.pop("job_description_id", None)
            attrs.pop("job_description_ids", None)
        elif multi_ids is not None:
            attrs["job_description_ids"] = multi_ids
            attrs.pop("job_description_id", None)
            attrs.pop("candidate_job_links", None)
        elif single_id is not None:
            attrs["job_description_ids"] = [single_id]
            attrs.pop("job_description_id", None)
            attrs.pop("candidate_job_links", None)
        elif self.partial is False and (
            "job_description_ids" in getattr(self, "initial_data", {})
            or "candidate_job_links" in getattr(self, "initial_data", {})
        ):
            if "candidate_job_links" in getattr(self, "initial_data", {}):
                attrs["candidate_job_links"] = []
            else:
                attrs["job_description_ids"] = []
            attrs.pop("job_description_id", None)

        return attrs


class ResumeParseUploadSerializer(serializers.Serializer):
    """Accept a temporary resume upload for autofill parsing only."""

    resume = LenientUploadedFileField(required=True, allow_null=False)

    def validate_resume(self, value):
        # Delegate the extension check to the resume service so supported
        # formats live in exactly one place (the parser config). Any future
        # additions (e.g. .rtf) automatically propagate to the API layer.
        from apps.candidates.services import resume_service

        name = getattr(value, "name", "") or ""
        try:
            resume_service.validate_supported_extension(name)
            resume_service.validate_resume_upload_security(value)
        except resume_service.ResumeParseError as exc:
            raise serializers.ValidationError(str(exc)) from exc
        return value


def resume_upload_list_from_request(request) -> list:
    """
    Collect all resume file objects from a multipart request.

    Supports the same field name repeated (HTML ``name="resumes"`` / ``getlist``),
    plus ``resumes[]`` and indexed keys like ``resumes[0]`` (some UIs and tools).
    """
    files = request.FILES
    if not files:
        return []
    for key in ("resumes", "resumes[]"):
        out = [f for f in files.getlist(key) if f]
        if out:
            return out
    indexed: dict[int, object] = {}
    for k in list(files.keys()):
        m = re.match(r"^resumes\[(\d+)\]$", k)
        if m:
            indexed[int(m.group(1))] = files[k]
    if indexed:
        return [indexed[i] for i in sorted(indexed)]
    return []


class ResumeBulkUploadSerializer(serializers.Serializer):
    """Input for POST /candidates/candidates/resume-bulk-upload/"""

    candidate_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=True,
    )


class ResumeDownloadSerializer(serializers.Serializer):
    """Input for POST /candidates/candidates/resumes/download/"""

    candidate_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=False,
        max_length=100,
    )

    def validate_candidate_ids(self, value: list[int]) -> list[int]:
        # Preserve user order while removing duplicates.
        return list(dict.fromkeys(value))


class BulkResumeParseUploadSerializer(serializers.Serializer):
    """
    Multipart handler: uses :func:`resume_upload_list_from_request` (repeated
    ``resumes`` parts, ``resumes[]``, or ``resumes[0]``-style keys), enforces
    limits, and extension checks via :func:`resume_service.validate_supported_extension`.
    """

    def validate(self, attrs: dict) -> dict:
        request = self.context.get("request")
        if not request:
            raise serializers.ValidationError("Request is required in serializer context.")
        from apps.candidates.services import resume_service

        files = resume_upload_list_from_request(request)
        if not files:
            raise serializers.ValidationError(
                {"resumes": "At least one resume file is required (field: resumes)."}
            )
        from core.upload_limits import (
            get_resume_bulk_max_files,
            get_resume_bulk_max_total_bytes,
            resume_bulk_total_too_large_message,
        )

        max_files = get_resume_bulk_max_files()
        if len(files) > max_files:
            raise serializers.ValidationError(
                {"resumes": f"At most {max_files} file(s) allowed per request."}
            )
        max_total = get_resume_bulk_max_total_bytes()
        total = sum(int(getattr(f, "size", 0) or 0) for f in files)
        if total > max_total:
            raise serializers.ValidationError({"resumes": resume_bulk_total_too_large_message()})
        for f in files:
            name = getattr(f, "name", "") or ""
            try:
                resume_service.validate_supported_extension(name)
                resume_service.validate_resume_upload_security(f)
            except resume_service.ResumeParseError as exc:
                raise serializers.ValidationError({"resumes": str(exc)}) from exc
        return {"resumes": list(files)}


class ATSScoreSerializer(serializers.Serializer):
    """Input for calculating general ATS profile score from a resume."""

    resume = LenientUploadedFileField(required=True, allow_null=False)

    def validate_resume(self, value):
        from apps.candidates.services import resume_service

        name = getattr(value, "name", "") or ""
        try:
            resume_service.validate_supported_extension(name)
            resume_service.validate_resume_upload_security(value)
        except resume_service.ResumeParseError as exc:
            raise serializers.ValidationError(str(exc)) from exc
        return value


class ATSScoreJDSerializer(serializers.Serializer):
    """Input for calculating ATS score against a Job Description."""

    resume = LenientUploadedFileField(required=True, allow_null=False)
    jd = LenientUploadedFileField(required=False, allow_null=True)
    jd_text = serializers.CharField(required=False, allow_blank=True)

    def validate_resume(self, value):
        from apps.candidates.services import resume_service

        name = getattr(value, "name", "") or ""
        try:
            resume_service.validate_supported_extension(name)
            resume_service.validate_resume_upload_security(value)
        except resume_service.ResumeParseError as exc:
            raise serializers.ValidationError(str(exc)) from exc
        return value

    def validate_jd(self, value):
        if not value:
            return value
        import os

        name = getattr(value, "name", "") or ""
        ext = os.path.splitext(name)[1].lower()
        if ext not in {".pdf", ".docx", ".txt"}:
            raise serializers.ValidationError(
                "Unsupported job description format. Please use PDF, DOCX, or TXT."
            )
        return value

    def validate(self, attrs):
        if not attrs.get("jd") and not attrs.get("jd_text"):
            raise serializers.ValidationError(
                "Either a Job Description file (jd) or text (jd_text) is required."
            )
        return attrs
