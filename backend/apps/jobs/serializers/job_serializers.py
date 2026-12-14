"""
Job Serializers
===============
Three-tier strategy:
  - JobDescriptionListSerializer       → lightweight list view
  - JobDescriptionDetailSerializer     → full read-only
  - JobDescriptionCreateUpdateSerializer → write with validation
"""

import os
import zipfile

from rest_framework import serializers

from django.contrib.auth import get_user_model

from core import enums
from apps.companies.validators import validate_assignable_company_member
from apps.leads import selectors as lead_selectors
from apps.jobs import selectors as job_selectors
from apps.jobs.job_refer_link_validation import (
    MAX_JOB_REFER_LINK_LENGTH,
    validate_job_refer_links_list,
)
from apps.jobs.models import JobDescription
from apps.leads.models import Lead
from core.upload_limits import validate_jd_file_size
from core.s3_helper import build_private_file_url
from core.serializers import UserMiniSerializer
from master.services.location_normalizer import coerce_location_field

User = get_user_model()


def _validate_jd_file_integrity(uploaded_file) -> None:
    """Reject files whose extension does not match readable PDF/DOCX/TXT bytes."""
    validate_jd_file_size(uploaded_file)
    name = getattr(uploaded_file, "name", "") or ""
    ext = os.path.splitext(name)[1].lower()
    if ext not in {".pdf", ".docx", ".txt"}:
        raise serializers.ValidationError("Unsupported job description format. Please use PDF, DOCX, or TXT.")

    try:
        uploaded_file.seek(0)
        head = uploaded_file.read(8)
        uploaded_file.seek(0)
    except Exception as exc:
        raise serializers.ValidationError("Could not read this job description file.") from exc

    if ext == ".pdf" and not head.startswith(b"%PDF-"):
        raise serializers.ValidationError("This file is not a valid PDF document.")

    if ext == ".docx":
        try:
            with zipfile.ZipFile(uploaded_file) as zf:
                names = set(zf.namelist())
                if "[Content_Types].xml" not in names or "word/document.xml" not in names:
                    raise serializers.ValidationError("This file is not a valid DOCX document.")
        except zipfile.BadZipFile as exc:
            raise serializers.ValidationError("This file is not a valid DOCX document.") from exc
        finally:
            try:
                uploaded_file.seek(0)
            except Exception:
                pass

    if ext == ".txt":
        try:
            sample = uploaded_file.read(4096)
            if isinstance(sample, bytes):
                for encoding in ("utf-8", "utf-8-sig", "latin-1"):
                    try:
                        sample.decode(encoding)
                        break
                    except UnicodeDecodeError:
                        continue
            uploaded_file.seek(0)
        except UnicodeDecodeError as exc:
            raise serializers.ValidationError("This file is not a readable TXT document.") from exc
        except Exception:
            try:
                uploaded_file.seek(0)
            except Exception:
                pass


class ArchivedByMiniSerializer(serializers.ModelSerializer):
    """Minimal user payload for archive audit fields."""

    class Meta:
        model = User
        fields = ("id", "email", "first_name", "last_name")
        read_only_fields = fields


class ClientJobRefField(serializers.IntegerField):
    """
    Optional client requisition number. Multipart may send '' for cleared numeric fields;
    coerce to null so the service can allocate an internal ref.
    """

    def to_internal_value(self, data):
        if data in ("", None):
            return None
        return super().to_internal_value(data)


class JobLeadMiniSerializer(serializers.ModelSerializer):
    """Minimal Lead representation embedded in job responses."""

    class Meta:
        model = Lead
        fields = ("id", "first_name", "last_name", "email", "company_name")


def _validate_job_owner(*, owner: User | None, request) -> User | None:
    """Ensure owner is assignable for the current user / company context."""
    return validate_assignable_company_member(
        assignee=owner,
        request=request,
        field_label="Job owner",
    )


class JobDescriptionListSerializer(serializers.ModelSerializer):
    """Lightweight serializer for list views."""

    lead = JobLeadMiniSerializer(read_only=True)
    lead_id = serializers.IntegerField(source="lead.id", read_only=True)
    owner = UserMiniSerializer(read_only=True)
    archived_by = ArchivedByMiniSerializer(read_only=True)
    has_jd_file = serializers.SerializerMethodField()
    jd_description = serializers.SerializerMethodField()

    class Meta:
        model = JobDescription
        fields = [
            "id", "lead_id", "lead", "owner",
            "client_job_id", "client_job_designation", "industry_designation",
            "salary_min", "salary_max", "salary_currency",
            "experience_min", "experience_max",
            "job_location", "job_type", "status", "has_jd_file", "jd_description", "tags",
            "mandatory_skills", "optional_skills", "key_responsibilities",
            "job_refer_links",
            "is_archived", "archived_at", "archived_by",
            "created_at", "updated_at", "last_activity_at",
        ]
        read_only_fields = [
            "id", "lead", "lead_id", "owner", "is_archived", "archived_at", "archived_by",
            "created_at", "updated_at", "last_activity_at",
        ]

    def get_has_jd_file(self, obj):
        return bool(obj.jd_description)

    def get_jd_description(self, obj):
        if not obj.jd_description:
            return None
        if self.context.get("skip_private_file_presign"):
            return None
        return build_private_file_url(obj.jd_description, request=self.context.get("request"))


class JobDescriptionDetailSerializer(serializers.ModelSerializer):
    """Full read-only representation for retrieve."""

    lead = JobLeadMiniSerializer(read_only=True)
    lead_id = serializers.IntegerField(source="lead.id", read_only=True)
    owner = UserMiniSerializer(read_only=True)
    archived_by = ArchivedByMiniSerializer(read_only=True)
    jd_description = serializers.SerializerMethodField()

    class Meta:
        model = JobDescription
        fields = "__all__"
        read_only_fields = [
            "id", "lead", "lead_id", "owner", "is_archived", "archived_at", "archived_by",
            "created_at", "updated_at",
        ]

    def get_jd_description(self, obj):
        return build_private_file_url(obj.jd_description, request=self.context.get("request"))


class JobDescriptionCreateUpdateSerializer(serializers.ModelSerializer):
    """Write serializer with validation. Delegates create/update to service via view."""

    lead = serializers.PrimaryKeyRelatedField(
        queryset=Lead.objects.none(),
        required=True,
    )
    owner = UserMiniSerializer(read_only=True)
    owner_id = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(is_active=True),
        source="owner",
        required=False,
        allow_null=True,
        write_only=True,
    )
    id = serializers.IntegerField(read_only=True)
    client_job_id = ClientJobRefField(required=False, allow_null=True, default=None)
    job_type = serializers.ChoiceField(
        choices=enums.JobTypeChoice.choices,
        required=False,
        default=enums.JobTypeChoice.FULL_TIME,
    )
    status = serializers.ChoiceField(
        choices=enums.JobStatusChoice.choices,
        required=False,
        default=enums.JobStatusChoice.OPEN,
    )
    jd_description = serializers.FileField(required=False, allow_null=True)
    tags = serializers.ListField(
        child=serializers.CharField(max_length=100),
        required=False,
        allow_empty=True,
    )
    mandatory_skills = serializers.ListField(
        child=serializers.CharField(max_length=1000),
        required=False,
        allow_empty=True,
    )
    optional_skills = serializers.ListField(
        child=serializers.CharField(max_length=1000),
        required=False,
        allow_empty=True,
    )
    key_responsibilities = serializers.ListField(
        child=serializers.CharField(max_length=2000),
        required=False,
        allow_empty=True,
    )
    job_refer_links = serializers.ListField(
        child=serializers.CharField(max_length=MAX_JOB_REFER_LINK_LENGTH, trim_whitespace=True),
        required=False,
        allow_empty=True,
    )
    activity_timeline = serializers.ListField(
        child=serializers.CharField(max_length=500, trim_whitespace=True),
        required=False,
        allow_empty=True,
    )
    next_actions = serializers.ListField(
        child=serializers.CharField(max_length=500, trim_whitespace=True),
        required=False,
        allow_empty=True,
    )

    class Meta:
        model = JobDescription
        fields = [
            "id", "lead", "owner", "owner_id",
            "client_job_id", "client_job_designation", "industry_designation",
            "salary_min", "salary_max", "salary_currency",
            "experience_min", "experience_max",
            "job_location", "job_type", "status", "jd_description", "tags",
            "mandatory_skills", "optional_skills", "key_responsibilities",
            "job_refer_links", "activity_timeline", "next_actions",
        ]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        user = getattr(request, "user", None) if request else None
        self.fields["lead"].queryset = lead_selectors.get_lead_write_queryset(user=user)

    def validate_job_refer_links(self, value: list) -> list:
        try:
            return validate_job_refer_links_list(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_job_location(self, value):
        return coerce_location_field(value)

    def validate_jd_description(self, value):
        if value is not None:
            _validate_jd_file_integrity(value)
        return value

    def validate_owner_id(self, value: User | None) -> User | None:
        return _validate_job_owner(owner=value, request=self.context.get("request"))

    def validate(self, attrs: dict) -> dict:
        instance = getattr(self, "instance", None)
        if instance is None and attrs.get("owner") is None:
            raise serializers.ValidationError({"owner_id": "Job owner is required."})

        smin, smax = attrs.get("salary_min"), attrs.get("salary_max")
        if smin is not None and smax is not None and smin > smax:
            raise serializers.ValidationError({"salary_max": "salary_max must be >= salary_min."})

        emin, emax = attrs.get("experience_min"), attrs.get("experience_max")
        if emin is not None and emax is not None and emin > emax:
            raise serializers.ValidationError({"experience_max": "experience_max must be >= experience_min."})

        lead = attrs.get("lead")
        if lead is None and instance is not None:
            lead = instance.lead

        if "client_job_id" in attrs:
            candidate_cid = attrs["client_job_id"]
        elif instance is not None:
            candidate_cid = instance.client_job_id
        else:
            candidate_cid = None

        if instance is None:
            check_client_job_id = True
        else:
            # Only re-check company-wide uniqueness when lead or client_job_id is actually changed,
            # so unrelated updates (e.g. next_actions, activity_timeline) are not blocked by legacy
            # cross-lead client_job_id duplicates within the same company.
            lead_changed = (
                "lead" in attrs
                and attrs["lead"] is not None
                and attrs["lead"].pk != instance.lead_id
            )
            cid_changed = (
                "client_job_id" in attrs
                and attrs["client_job_id"] != instance.client_job_id
            )
            check_client_job_id = lead_changed or cid_changed

        if check_client_job_id and lead is not None and candidate_cid is not None:
            qs = job_selectors.job_qs_same_client_company(
                lead=lead,
                include_deleted=True,
            ).filter(client_job_id=candidate_cid)
            if instance is not None:
                qs = qs.exclude(pk=instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {
                        "client_job_id": "This job reference is already in use for this company.",
                    }
                )

        return attrs

    def to_representation(self, instance):
        """Expose the same signed/absolute JD URL strategy as list/detail serializers."""
        ret = super().to_representation(instance)
        ret["jd_description"] = build_private_file_url(
            instance.jd_description, request=self.context.get("request")
        )
        return ret


class BestMatchCountsSerializer(serializers.Serializer):
    """POST body for batch best-match counts."""

    job_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=False,
        max_length=100,
    )


class RemoveFromShortlistSerializer(serializers.Serializer):
    """POST body for removing a candidate from a job shortlist pool."""

    candidate_id = serializers.IntegerField(min_value=1)


class JobDescriptionParseTextSerializer(serializers.Serializer):
    """Accept pasted JD plain / rich text for the same autofill rules as file upload."""

    jd_text = serializers.CharField(required=True, allow_blank=True, max_length=500_000)


class JobDescriptionParseUploadSerializer(serializers.Serializer):
    """Accept a temporary JD upload for job autofill parsing only."""

    jd_description = serializers.FileField(required=True, allow_null=False)

    def validate_jd_description(self, value):
        _validate_jd_file_integrity(value)
        return value
