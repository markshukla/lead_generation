"""
URL configuration for lead_generation project.
"""

from django.contrib import admin
from django.urls import path, include
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)
from django.conf import settings
from django.conf.urls.static import static
from django.http import JsonResponse

from core.views.public_config import PublicConfigView


def health_check(request):
    return JsonResponse({"success": True, "data": {"status": "ok"}})


urlpatterns = [
    path("admin/", admin.site.urls),
    path("schema/", SpectacularAPIView.as_view(), name="schema"),
    path("docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
    path("redocs/", SpectacularRedocView.as_view(url_name="schema"), name="redoc"),
    path("auth/", include("apps.authentication.urls")),
    path("candidates/", include("apps.candidates.urls")),
    path("health/", health_check, name="health_check"),
    path("config/public/", PublicConfigView.as_view(), name="public_config"),
    path("leads/", include("apps.leads.urls")),
    path("jobs/", include("apps.jobs.urls")),
    path("interviews/", include("apps.interviews.urls")),
    path("emails/", include("apps.email_sync.urls")),
    path("notes/", include("apps.notes.urls")),
    path("event-calendar/", include("apps.event_calendar.urls")),
    path("notifications/", include("apps.notifications.urls")),
    path("companies/", include("apps.companies.urls")),
    path("benchpool/", include("apps.benchpool.urls")),
    path("master/", include("master.urls")),
]

if getattr(settings, "ENABLE_WHATSAPP", False):
    urlpatterns.append(path("whatsapp/", include("apps.whatsapp.urls")))

urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)
urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

if settings.DEBUG:
    urlpatterns += [
        path("__debug__/", include("debug_toolbar.urls")),
    ]
