"""
Note Serializers
================
"""

from rest_framework import serializers

from apps.notes.models import Note


class NoteListSerializer(serializers.ModelSerializer):
    """Read-only list/retrieve serializer."""

    user = serializers.PrimaryKeyRelatedField(read_only=True)

    class Meta:
        model  = Note
        fields = ("id", "user", "lead", "candidate", "note", "created_at", "updated_at")
        read_only_fields = fields


class NoteCreateSerializer(serializers.ModelSerializer):
    """Write serializer for creating notes. User injected from view."""

    user = serializers.PrimaryKeyRelatedField(read_only=True)

    class Meta:
        model  = Note
        fields = ("id", "user", "lead", "candidate", "note", "created_at", "updated_at")
        read_only_fields = ("id", "user", "created_at", "updated_at")

    def validate(self, attrs):
        lead      = attrs.get("lead")
        candidate = attrs.get("candidate")
        if bool(lead) == bool(candidate):
            raise serializers.ValidationError(
                {"non_field_errors": ["Send exactly one of: lead or candidate."]}
            )
        return attrs


class NoteUpdateSerializer(serializers.ModelSerializer):
    """Partial update — only the note text is editable."""

    class Meta:
        model  = Note
        fields = ("note",)

    def validate(self, attrs):
        if "note" in attrs and not str(attrs["note"]).strip():
            raise serializers.ValidationError({"note": ["Note cannot be blank."]})
        return attrs
