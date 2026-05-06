"""
Note Service
============
Write helpers for Note.
"""

from django.db import transaction

from apps.notes.models import Note
from core.utils import update_instance


@transaction.atomic
def create_note(validated_data: dict, user) -> Note:
    validated_data["user"] = user
    return Note.objects.create(**validated_data)


@transaction.atomic
def update_note(instance: Note, validated_data: dict) -> Note:
    return update_instance(instance, validated_data)


@transaction.atomic
def delete_note(instance: Note) -> None:
    instance.delete()
