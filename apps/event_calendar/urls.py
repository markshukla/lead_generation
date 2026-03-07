from rest_framework.routers import DefaultRouter
from apps.event_calendar.views import CalendarEventViewSet

router = DefaultRouter()
router.register("calendar-events", CalendarEventViewSet, basename="calendar-event")

urlpatterns = router.urls
