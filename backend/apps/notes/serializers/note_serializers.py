"""
Note Serializers
================
"""

from collections.abc import Mapping

from rest_framework import serializers

from apps.candidates import selectors as candidate_selectors
from apps.jobs import selectors as job_selectors
from apps.leads import selectors as lead_selectors
from apps.notes.models import Note


def _copy_note_input(data):
    if isinstance(data, Mapping):
        copied = data.copy()
    else:
        copied = dict(data)
    return copied


def _validate_exactly_one_note_target(attrs: dict) -> dict:
    lead = attrs.get("lead")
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
    lead = attrs.get("lead")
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
            "lead",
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

    class Meta:
        model  = Note
        fields = (
            "id",
            "user",
            "lead",
            "candidate",
            "job_description",
            "note",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "user", "created_at", "updated_at")

    def to_internal_value(self, data):
        raw = _copy_note_input(data)
        has_lead = raw.get("lead") not in (None, "")
        has_client = raw.get("client") not in (None, "")
        if has_lead and has_client and str(raw.get("lead")) != str(raw.get("client")):
            raise serializers.ValidationError(
                {"non_field_errors": ["Send either lead or client, not both."]}
            )
        if has_client and not has_lead:
            raw["lead"] = raw.get("client")
        raw.pop("client", None)
        return super().to_internal_value(raw)

    def to_representation(self, instance):
        return NoteListSerializer(instance, context=self.context).data

    def validate(self, attrs):
        attrs = _validate_exactly_one_note_target(attrs)
        request = self.context.get("request")
        user = getattr(request, "user", None) if request else None
        company_id = request.headers.get("X-Company-Id") if request else None
        if user is None or not user.is_authenticated:
            raise serializers.ValidationError("Authentication required.")
        return _validate_note_target_access(attrs, user=user, company_id=company_id)


class NoteUpdateSerializer(serializers.ModelSerializer):
    """Partial update — only the note text is editable."""

    class Meta:
        model  = Note
        fields = ("note",)

    def validate(self, attrs):
        if "note" in attrs and not str(attrs["note"]).strip():
            raise serializers.ValidationError({"note": ["Note cannot be blank."]})
        return attrs

    def to_representation(self, instance):
        return NoteListSerializer(instance, context=self.context).data
