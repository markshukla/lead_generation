from rest_framework.views import APIView
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema
from core.mixins import AuthenticatedOrAnonymousAPIMixin
from master.helpers import search_google_places
from master.api_descriptions import (
    GoogleMapLocationSearchExtender_GET
)

# Create your views here.

class GoogleMapLocationSearchExtender(AuthenticatedOrAnonymousAPIMixin, APIView):
    """
    API endpoint for extended Google Map location search.
    """
    @extend_schema(**GoogleMapLocationSearchExtender_GET)
    def get(self, request):
        input_text = request.query_params.get("input")
        if not input_text:
            return Response({"error": "input query param is required"}, status=400)

        descriptions = search_google_places(input_text)
        return Response(descriptions)

