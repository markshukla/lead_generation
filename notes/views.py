# notes/views.py
from rest_framework import viewsets
from rest_framework.permissions import IsAuthenticated

from notes.models import Note
from notes.serializers import (
    NoteListSerializer,
    NoteCreateSerializer,
    NoteUpdateSerializer,
)


class NoteViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = (
            Note.objects.select_related("user", "lead", "candidate")
            .filter(user=self.request.user)
            .order_by("-created_at")
        )

        
        lead_id = self.request.query_params.get("lead")
        candidate_id = self.request.query_params.get("candidate")

        if lead_id:
            qs = qs.filter(lead_id=lead_id)
        if candidate_id:
            qs = qs.filter(candidate_id=candidate_id)

        return qs

    def get_serializer_class(self):

        if self.action == "create":
            return NoteCreateSerializer
        if self.action in ("update", "partial_update"):
            return NoteUpdateSerializer
        return NoteListSerializer

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)
