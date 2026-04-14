"""
Note Views
==========
"""

from rest_framework import viewsets

from apps.notes import selectors as note_selectors
from apps.notes import services as note_services
from apps.notes.models import Note
from core.mixins import SuccessResponseEnvelopeMixin
from apps.notes.serializers import (
    NoteListSerializer,
    NoteCreateSerializer,
    NoteUpdateSerializer,
)


class NoteViewSet(SuccessResponseEnvelopeMixin, viewsets.ModelViewSet):
    """
    CRUD ViewSet for Note.
    Users can only access their own notes.
    Supports ?lead=<id> and ?candidate=<id> query filters.
    """


    queryset = Note.objects.none()

    def get_queryset(self):
        return note_selectors.get_note_queryset(
            user=self.request.user,
            lead_id=self.request.query_params.get("lead"),
            candidate_id=self.request.query_params.get("candidate"),
        )

    def get_serializer_class(self):
        if self.action == "create":
            return NoteCreateSerializer
        if self.action in ("update", "partial_update"):
            return NoteUpdateSerializer
        return NoteListSerializer

    def perform_create(self, serializer):
        instance = note_services.create_note(
            validated_data=serializer.validated_data,
            user=self.request.user,
        )
        serializer.instance = instance

    def perform_update(self, serializer):
        note_services.update_note(
            instance=serializer.instance,
            validated_data=serializer.validated_data,
        )

    def perform_destroy(self, instance):
        note_services.delete_note(instance)
