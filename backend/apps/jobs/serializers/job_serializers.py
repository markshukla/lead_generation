"""
Job Serializers
===============
Three-tier strategy:
  - JobDescriptionListSerializer       → lightweight list view
  - JobDescriptionDetailSerializer     → full read-only
  - JobDescriptionCreateUpdateSerializer → write with validation
"""

from rest_framework import serializers

from core import enums
from apps.leads import selectors as lead_selectors
from apps.jobs.models import JobDescription
from apps.leads.models import Lead


class JobLeadMiniSerializer(serializers.ModelSerializer):
    """Minimal Lead representation embedded in job responses."""

    class Meta:
        model = Lead
        fields = ("id", "first_name", "last_name", "email", "company_name")


class JobDescriptionListSerializer(serializers.ModelSerializer):
    """Lightweight serializer for list views."""

    lead = JobLeadMiniSerializer(read_only=True)
    lead_id = serializers.IntegerField(source="lead.id", read_only=True)

    class Meta:
        model = JobDescription
        fields = [
            "id", "lead_id", "lead",
            "client_job_id", "client_job_designation", "industry_designation",
            "salary_min", "salary_max", "salary_currency",
            "experience_min", "experience_max",
            "job_location", "job_type", "status", "jd_description", "tags",
            "created_at", "updated_at",
        ]
        read_only_fields = ["id", "lead", "lead_id", "created_at", "updated_at"]


class JobDescriptionDetailSerializer(serializers.ModelSerializer):
    """Full read-only representation for retrieve."""

    lead = JobLeadMiniSerializer(read_only=True)
    lead_id = serializers.IntegerField(source="lead.id", read_only=True)

    class Meta:
        model = JobDescription
        fields = "__all__"
        read_only_fields = ["id", "lead", "lead_id", "created_at", "updated_at"]


class JobDescriptionCreateUpdateSerializer(serializers.ModelSerializer):
    """Write serializer with validation. Delegates create/update to service via view."""

    lead = serializers.PrimaryKeyRelatedField(
        queryset=lead_selectors.get_lead_write_queryset(),
        required=True,
    )
    client_job_id = serializers.IntegerField(required=False, allow_null=True)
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

    class Meta:
        model = JobDescription
        fields = [
            "lead",
            "client_job_id", "client_job_designation", "industry_designation",
            "salary_min", "salary_max", "salary_currency",
            "experience_min", "experience_max",
            "job_location", "job_type", "status", "jd_description", "tags",
        ]

    def validate(self, attrs: dict) -> dict:
        smin, smax = attrs.get("salary_min"), attrs.get("salary_max")
        if smin is not None and smax is not None and smin > smax:
            raise serializers.ValidationError({"salary_max": "salary_max must be >= salary_min."})

        emin, emax = attrs.get("experience_min"), attrs.get("experience_max")
        if emin is not None and emax is not None and emin > emax:
            raise serializers.ValidationError({"experience_max": "experience_max must be >= experience_min."})

        return attrs


class BestMatchCountsSerializer(serializers.Serializer):
    """POST body for batch best-match counts."""

    job_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=False,
        max_length=100,
    )
