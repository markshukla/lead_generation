"""
Note Serializers
================
"""

from rest_framework import serializers

from apps.candidates import selectors as candidate_selectors
from apps.jobs import selectors as job_selectors
from apps.leads import selectors as lead_selectors
from apps.leads.models import Client
from apps.notes.models import Note


def _validate_exactly_one_note_target(attrs: dict) -> dict:
    lead = attrs.get("lead")  # the `client` field writes to `lead` (source="lead")
    candidate = attrs.get("candidate")
    job_description = attrs.get("job_description")
    targets = [bool(lead), bool(candidate), bool(job_description)]
    if sum(targets) != 1:
        raise serializers.ValidationError(
            {
                "non_field_errors": [
                    "Send exactly one of: lead, candidate, or job_description.",
                ]
            }
        )
    return attrs


def _validate_note_target_access(attrs: dict, *, user, company_id: str | None = None) -> dict:
    lead = attrs.get("lead")  # the `client` field writes to `lead` (source="lead")
    if lead is not None and not lead_selectors.get_lead_queryset(
        user=user,
        company_id=company_id,
    ).filter(pk=lead.pk).exists():
        raise serializers.ValidationError({"lead": ["You do not have access to this client."]})

    candidate = attrs.get("candidate")
    if (
        candidate is not None
        and not candidate_selectors.get_candidate_visibility_queryset(
            user=user,
            company_id=company_id,
        )
        .filter(pk=candidate.pk)
        .exists()
    ):
        raise serializers.ValidationError({"candidate": ["You do not have access to this candidate."]})

    job_description = attrs.get("job_description")
    if (
        job_description is not None
        and not job_selectors.get_job_queryset_for_user(
            user=user,
            company_id=company_id,
        )
        .filter(pk=job_description.pk)
        .exists()
    ):
        raise serializers.ValidationError({"job_description": ["You do not have access to this job."]})

    return attrs


class NoteListSerializer(serializers.ModelSerializer):
    """Read-only list/retrieve serializer."""

    user = serializers.PrimaryKeyRelatedField(read_only=True)
    client = serializers.PrimaryKeyRelatedField(source="lead", read_only=True)

    class Meta:
        model  = Note
        fields = (
            "id",
            "user",
            "client",
            "candidate",
            "job_description",
            "note",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class NoteCreateSerializer(serializers.ModelSerializer):
    """Write serializer for creating notes. User injected from view."""

    user = serializers.PrimaryKeyRelatedField(read_only=True)
    client = serializers.PrimaryKeyRelatedField(
        source="lead",
        queryset=Client.objects.all(),
        allow_null=True,
        required=False,
    )
    pipeline_job_id = serializers.IntegerField(
        required=False,
        allow_null=True,
        write_only=True,
        help_text="When creating a candidate note from a job shortlist, bumps that job's activity.",
    )

    class Meta:
        model  = Note
        fields = (
            "id",
            "user",
            "client",
            "candidate",
            "job_description",
            "note",
            "pipeline_job_id",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "user", "created_at", "updated_at")

    def validate(self, attrs):
        attrs = _validate_exactly_one_note_target(attrs)
        request = self.context.get("request")
        user = getattr(request, "user", None) if request else None
        company_id = request.headers.get("X-Company-Id") if request else None
        if user is None or not user.is_authenticated:
            raise serializers.ValidationError("Authentication required.")
        attrs = _validate_note_target_access(attrs, user=user, company_id=company_id)
        pipeline_job_id = attrs.get("pipeline_job_id")
        if pipeline_job_id is not None:
            if attrs.get("candidate") is None:
                raise serializers.ValidationError(
                    {"pipeline_job_id": ["pipeline_job_id requires a candidate note target."]}
                )
        return attrs


class NoteUpdateSerializer(serializers.ModelSerializer):
    """Partial update — only the note text is editable."""

    pipeline_job_id = serializers.IntegerField(
        required=False,
        allow_null=True,
        write_only=True,
        help_text="When editing a candidate note from a job shortlist, bumps that job's activity.",
    )

    class Meta:
        model  = Note
        fields = ("note", "pipeline_job_id")

    def validate(self, attrs):
        if "note" in attrs and not str(attrs["note"]).strip():
            raise serializers.ValidationError({"note": ["Note cannot be blank."]})
        return attrs

    def to_representation(self, instance):
        # Return the full note (id, timestamps, target) so clients can merge
        # the edit into their cached list instead of receiving just the text.
        return NoteListSerializer(instance, context=self.context).data
