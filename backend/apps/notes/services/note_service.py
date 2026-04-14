"""
Note Service
============
Write helpers for Note.
"""

from django.db import transaction

from apps.notes.models import Note
from core.utils import update_instance


def sync_candidate_denormalized_notes(candidate_id: int) -> None:
    """
    Mirror all candidate-linked Note rows into Candidate.notes (newest first).

    The Contact Candidate UI persists each entry as a row in `notes`; recruiters
    often inspect `candidates.notes` in SQL/admin. Keeping them in sync avoids
    confusion that saves "did not reach the database".
    """
    from apps.candidates.models import Candidate

    texts = list(
        Note.objects.filter(candidate_id=candidate_id)
        .order_by("-created_at")
        .values_list("note", flat=True)
    )
    aggregated = "\n\n".join((t or "").strip() for t in texts if (t or "").strip())
    Candidate.objects.filter(pk=candidate_id).update(notes=aggregated)


@transaction.atomic
def create_note(validated_data: dict, user) -> Note:
    validated_data["user"] = user
    instance = Note.objects.create(**validated_data)
    if instance.candidate_id:
        sync_candidate_denormalized_notes(instance.candidate_id)
    return instance


@transaction.atomic
def update_note(instance: Note, validated_data: dict) -> Note:
    instance = update_instance(instance, validated_data)
    if instance.candidate_id:
        sync_candidate_denormalized_notes(instance.candidate_id)
    return instance


@transaction.atomic
def delete_note(instance: Note) -> None:
    candidate_id = instance.candidate_id
    instance.delete()
    if candidate_id:
        sync_candidate_denormalized_notes(candidate_id)
