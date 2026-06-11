"""Public, unauthenticated configuration the SPA needs before login."""

from django.http import JsonResponse
from django.views import View

from core.upload_limits import public_upload_config


class PublicConfigView(View):
    """GET /config/public/ — upload limits and other safe client settings."""

    def get(self, request):
        return JsonResponse({"success": True, "data": public_upload_config()})
