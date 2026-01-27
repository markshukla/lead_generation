# jobs/serializers.py
from rest_framework import serializers
from .models import JobDescription
from leads.models import Lead


class JobLeadMiniSerializer(serializers.ModelSerializer):
    class Meta:
        model = Lead
        fields = ("id", "first_name", "last_name", "email", "company_name")


class JobDescriptionListSerializer(serializers.ModelSerializer):
    lead = JobLeadMiniSerializer(read_only=True)
    lead_id = serializers.IntegerField(source="lead.id", read_only=True)

    class Meta:
        model = JobDescription
        fields = [
            "id",
            "lead_id",
            "lead",
            "client_job_id",
            "client_job_designation",
            "market_job_designation",
            "salary_min",
            "salary_max",
            "salary_currency",
            "experience_min",
            "experience_max",
            "job_location",
            "job_type",
            "jd_description",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "lead", "lead_id", "created_at", "updated_at"]


class JobDescriptionDetailSerializer(serializers.ModelSerializer):
    lead = JobLeadMiniSerializer(read_only=True)
    lead_id = serializers.IntegerField(source="lead.id", read_only=True)

    class Meta:
        model = JobDescription
        fields = "__all__"
        read_only_fields = ["id", "lead", "lead_id", "created_at", "updated_at"]


class JobDescriptionCreateUpdateSerializer(serializers.ModelSerializer):
    # Write: accept lead as ID
    lead = serializers.PrimaryKeyRelatedField(queryset=Lead.objects.all(), required=True)

    jd_description = serializers.FileField(required=False, allow_null=True)

    class Meta:
        model = JobDescription
        fields = [
            "lead",
            "client_job_id",
            "client_job_designation",
            "market_job_designation",
            "salary_min",
            "salary_max",
            "salary_currency",
            "experience_min",
            "experience_max",
            "job_location",
            "job_type",
            "jd_description",
        ]

    def validate(self, attrs):
        # optional sanity checks
        smin = attrs.get("salary_min")
        smax = attrs.get("salary_max")
        if smin is not None and smax is not None and smin > smax:
            raise serializers.ValidationError({"salary_max": "salary_max must be >= salary_min."})

        emin = attrs.get("experience_min")
        emax = attrs.get("experience_max")
        if emin is not None and emax is not None and emin > emax:
            raise serializers.ValidationError({"experience_max": "experience_max must be >= experience_min."})

        return attrs
