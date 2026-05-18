"""
Interview Serializers
=====================
Serializers for interview QnA sessions.
"""

from rest_framework import serializers

from apps.candidates.models import Candidate
from apps.interviews.choices import InterviewRound, InterviewStage, InterviewStatus
from apps.interviews.models import InterviewQnA
from apps.jobs.models import JobDescription
from apps.leads.models import Lead


class InterviewQnASerializer(serializers.ModelSerializer):
    """CRUD serializer for candidate/job interview QnA sessions."""

    candidate = serializers.PrimaryKeyRelatedField(queryset=Candidate.objects.all())
    job = serializers.PrimaryKeyRelatedField(queryset=JobDescription.objects.all())
    lead = serializers.PrimaryKeyRelatedField(
        queryset=Lead.objects.all(),
        required=False,
        allow_null=True,
    )
    interview_round = serializers.ChoiceField(
        choices=InterviewRound.choices,
        required=False,
        default=InterviewRound.HR,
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
            if rating is not None and not isinstance(rating, int):
                raise serializers.ValidationError(f"Item {index + 1} rating must be an integer.")
            stage = item.get("stage", "")
            if stage and stage not in InterviewStage.values:
                raise serializers.ValidationError(f"Item {index + 1} stage is not a valid choice.")
        return value
