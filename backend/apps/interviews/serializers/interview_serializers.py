"""
Interview Serializers
=====================
Serializers for interview QnA sessions.
"""

import math

from rest_framework import serializers

from apps.candidates.models import Candidate
from apps.interviews.choices import InterviewRound, InterviewStage, InterviewStatus
from apps.interviews.models import InterviewQnA
from apps.jobs.models import JobDescription
from apps.leads.models import Lead


def _is_half_point(value) -> bool:
    """True for ints and floats that are whole or half numbers (3, 3.5); never bools."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    return math.isfinite(value) and float(value * 2).is_integer()


class InterviewQnASerializer(serializers.ModelSerializer):
    """CRUD serializer for candidate/job interview QnA sessions."""

    candidate = serializers.PrimaryKeyRelatedField(queryset=Candidate.objects.all())
    job = serializers.PrimaryKeyRelatedField(queryset=JobDescription.objects.all())
    lead = serializers.PrimaryKeyRelatedField(
        queryset=Lead.objects.all(),
        required=False,
        allow_null=True,
    )
    # Free text: the UI offers InterviewRound values as defaults plus custom rounds.
    interview_round = serializers.CharField(
        max_length=50,
        required=False,
        default=InterviewRound.HR,
        trim_whitespace=True,
    )
    interviewer_name = serializers.CharField(
        max_length=150,
        required=False,
        allow_blank=True,
        trim_whitespace=True,
    )
    interview_status = serializers.ChoiceField(
        choices=InterviewStatus.choices,
        required=False,
        default=InterviewStatus.SCHEDULED,
    )
    candidate_name = serializers.CharField(source="candidate.full_name", read_only=True)
    candidate_email = serializers.EmailField(source="candidate.primary_email", read_only=True)
    candidate_status = serializers.CharField(source="candidate.status", read_only=True)
    job_title = serializers.SerializerMethodField()
    lead_company = serializers.CharField(source="lead.company_name", read_only=True)

    class Meta:
        model = InterviewQnA
        fields = [
            "id",
            "candidate",
            "candidate_name",
            "candidate_email",
            "candidate_status",
            "job",
            "job_title",
            "lead",
            "lead_company",
            "candidate_answer",
            "interview_round",
            "interview_status",
            "interviewer_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "candidate_name",
            "candidate_email",
            "candidate_status",
            "job_title",
            "lead_company",
            "created_at",
            "updated_at",
        ]

    def get_job_title(self, obj: InterviewQnA) -> str:
        return obj.job.client_job_designation or obj.job.industry_designation or "Job"

    def validate_candidate_answer(self, value):
        if value in (None, ""):
            return []
        if not isinstance(value, list):
            raise serializers.ValidationError("candidate_answer must be a list of question/answer objects.")
        for index, item in enumerate(value):
            if not isinstance(item, dict):
                raise serializers.ValidationError(f"Item {index + 1} must be an object.")
            question = str(item.get("question", "")).strip()
            answer = item.get("answer", "")
            rating = item.get("rating", None)
            if not question:
                raise serializers.ValidationError(f"Item {index + 1} requires question.")
            if answer is not None and not isinstance(answer, str):
                raise serializers.ValidationError(f"Item {index + 1} answer must be text.")
            if rating is not None and not _is_half_point(rating):
                raise serializers.ValidationError(
                    f"Item {index + 1} rating must be a whole or half number (e.g. 3 or 3.5)."
                )
            stage = item.get("stage", "")
            if stage and stage not in InterviewStage.values:
                raise serializers.ValidationError(f"Item {index + 1} stage is not a valid choice.")
        return value
