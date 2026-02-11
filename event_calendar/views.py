from rest_framework.viewsets import ModelViewSet
from rest_framework.exceptions import PermissionDenied
from .models import CalendarEvent
from .serializers import CalendarEventSerializer


class CalendarEventViewSet(ModelViewSet):
    serializer_class = CalendarEventSerializer
    
    ordering_fields = ["start_at", "end_at"]
    ordering = ["-start_at"]


    def get_queryset(self):
        return (
            CalendarEvent.objects
            .filter(created_by=self.request.user)
            .select_related("created_by", "lead", "candidate")
            .prefetch_related("recipients", "attachments")
        )

    def perform_update(self, serializer):
        if serializer.instance.created_by != self.request.user:
            raise PermissionDenied()
        serializer.save()

