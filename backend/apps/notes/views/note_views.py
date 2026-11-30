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
    Supports ?lead=<id>, ?candidate=<id>, and ?job_description=<id> query filters.
    Bulk list filters: ?job_description__in=1,2,3 or ?candidate__in=1,2,3
    """

    queryset = Note.objects.none()

    @staticmethod
    def _parse_id_list(request, singular_key: str, plural_key: str) -> list[str] | None:
        values = request.query_params.getlist(plural_key)
        if not values:
            raw = request.query_params.get(plural_key)
            if raw:
                values = [raw]
        if not values:
            single = request.query_params.get(singular_key)
            return [single] if single else None
        expanded: list[str] = []
        for value in values:
            expanded.extend(part.strip() for part in str(value).split(",") if part.strip())
        return expanded or None

    def get_queryset(self):
        job_description_id = (
            self.request.query_params.get("job_description")
            or self.request.query_params.get("job_description_id")
        )
        candidate_id = self.request.query_params.get("candidate")
        lead_id = self.request.query_params.get("lead")

        job_description_ids = None
        candidate_ids = None
        lead_ids = None
        if not job_description_id:
            job_description_ids = self._parse_id_list(
                self.request, "job_description", "job_description__in"
            )
        if not candidate_id:
            candidate_ids = self._parse_id_list(self.request, "candidate", "candidate__in")
        if not lead_id:
            lead_ids = self._parse_id_list(self.request, "lead", "lead__in")

        return note_selectors.get_note_queryset(
            user=self.request.user,
            lead_id=lead_id,
            candidate_id=candidate_id,
            job_description_id=job_description_id,
            lead_ids=lead_ids,
            candidate_ids=candidate_ids,
            job_description_ids=job_description_ids,
        )

    def get_serializer_class(self):
        if self.action == "create":
            return NoteCreateSerializer
        if self.action in ("update", "partial_update"):
            return NoteUpdateSerializer
        return NoteListSerializer

    def perform_create(self, serializer):
        validated_data = dict(serializer.validated_data)
        pipeline_job_id = validated_data.pop("pipeline_job_id", None)
        company_id = self.request.headers.get("X-Company-Id") or None
        instance = note_services.create_note(
            validated_data=validated_data,
            user=self.request.user,
            company_id=company_id,
            pipeline_job_id=pipeline_job_id,
        )
        serializer.instance = instance

    def perform_update(self, serializer):
        validated_data = dict(serializer.validated_data)
        pipeline_job_id = validated_data.pop("pipeline_job_id", None)
        company_id = self.request.headers.get("X-Company-Id") or None
        note_services.update_note(
            instance=serializer.instance,
            validated_data=validated_data,
            user=self.request.user,
            company_id=company_id,
            pipeline_job_id=pipeline_job_id,
        )

    def perform_destroy(self, instance):
        note_services.delete_note(instance)
