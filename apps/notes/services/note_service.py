"""
Note Service
============
"""

from django.db import transaction

from apps.notes.models import Note


def get_note_queryset(user, lead_id=None, candidate_id=None):
    """Return notes for the given user, optionally filtered by lead or candidate."""
    qs = (
        Note.objects
        .select_related("user", "lead", "candidate")
        .filter(user=user)
        .order_by("-created_at")
    )
    if lead_id:
        qs = qs.filter(lead_id=lead_id)
    if candidate_id:
        qs = qs.filter(candidate_id=candidate_id)
    return qs


@transaction.atomic
def create_note(validated_data: dict, user) -> Note:
    validated_data["user"] = user
    return Note.objects.create(**validated_data)


@transaction.atomic
def update_note(instance: Note, validated_data: dict) -> Note:
    for field, value in validated_data.items():
        setattr(instance, field, value)
    instance.save()
    return instance
