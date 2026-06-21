"""
Job Serializers
===============
Three-tier strategy:
  - JobDescriptionListSerializer       → lightweight list view
  - JobDescriptionDetailSerializer     → full read-only
  - JobDescriptionCreateUpdateSerializer → write with validation
"""

from rest_framework import serializers

from django.contrib.auth import get_user_model

from core import enums
from apps.candidates.services import resume_service
from apps.companies import selectors as company_selectors
from apps.leads import selectors as lead_selectors
from apps.jobs import selectors as job_selectors
from apps.jobs.models import JobDescription
from apps.leads.models import Lead
from core.s3_helper import build_private_file_url, list_storage_file_basename
from core.serializers import UserMiniSerializer

User = get_user_model()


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
    if owner is None:
        return None
    if request is None or not getattr(request, "user", None) or not request.user.is_authenticated:
        raise serializers.ValidationError("Authentication required to assign a job owner.")
    user = request.user
    if user.is_superuser or user.is_staff:
        return owner
    company_id = company_selectors.resolve_company_id_for_user(
        user=user,
        company_id_header=request.headers.get("X-Company-Id"),
    )
    if company_id:
        member_ids = company_selectors.get_active_member_user_ids(company_id=company_id)
        if owner.pk not in member_ids:
            raise serializers.ValidationError("Owner must be an active company member.")
        return owner
    if owner.pk != user.pk:
        raise serializers.ValidationError("You can only assign yourself as the job owner.")
    return owner


class JobDescriptionListSerializer(serializers.ModelSerializer):
    """Lightweight serializer for list views."""

    lead = JobLeadMiniSerializer(read_only=True)
    lead_id = serializers.IntegerField(source="lead.id", read_only=True)
    owner = UserMiniSerializer(read_only=True)
    archived_by = ArchivedByMiniSerializer(read_only=True)
    jd_description = serializers.SerializerMethodField()

    class Meta:
        model = JobDescription
        fields = [
            "id", "lead_id", "lead", "owner",
            "client_job_id", "client_job_designation", "industry_designation",
            "salary_min", "salary_max", "salary_currency",
            "experience_min", "experience_max",
            "job_location", "job_type", "status", "jd_description", "tags",
            "mandatory_skills", "optional_skills", "key_responsibilities",
            "is_archived", "archived_at", "archived_by",
            "created_at", "updated_at",
        ]
        read_only_fields = [
            "id", "lead", "lead_id", "owner", "is_archived", "archived_at", "archived_by",
            "created_at", "updated_at",
        ]

    def get_jd_description(self, obj):
        # List: avoid per-row S3 presign; edit/detail use jd-file or retrieve.
        return list_storage_file_basename(obj.jd_description)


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
        queryset=lead_selectors.get_lead_write_queryset(),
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

    class Meta:
        model = JobDescription
        fields = [
            "id", "lead", "owner", "owner_id",
            "client_job_id", "client_job_designation", "industry_designation",
            "salary_min", "salary_max", "salary_currency",
            "experience_min", "experience_max",
            "job_location", "job_type", "status", "jd_description", "tags",
            "mandatory_skills", "optional_skills", "key_responsibilities",
        ]

    def validate_owner_id(self, value: User | None) -> User | None:
        return _validate_job_owner(owner=value, request=self.context.get("request"))

    def validate(self, attrs: dict) -> dict:
        smin, smax = attrs.get("salary_min"), attrs.get("salary_max")
        if smin is not None and smax is not None and smin > smax:
            raise serializers.ValidationError({"salary_max": "salary_max must be >= salary_min."})

        emin, emax = attrs.get("experience_min"), attrs.get("experience_max")
        if emin is not None and emax is not None and emin > emax:
            raise serializers.ValidationError({"experience_max": "experience_max must be >= experience_min."})

        instance = getattr(self, "instance", None)
        lead = attrs.get("lead")
        if lead is None and instance is not None:
            lead = instance.lead

        if "client_job_id" in attrs:
            candidate_cid = attrs["client_job_id"]
        elif instance is not None:
            candidate_cid = instance.client_job_id
        else:
            candidate_cid = None

        if lead is not None and candidate_cid is not None:
            qs = job_selectors.job_qs_same_client_company(lead=lead).filter(client_job_id=candidate_cid)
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
        name = getattr(value, "name", "") or ""
        try:
            resume_service.validate_supported_extension(name)
        except resume_service.ResumeParseError as exc:
            raise serializers.ValidationError(
                str(exc).replace("resume", "job description")
            ) from exc
        return value
