from drf_spectacular.utils import OpenApiParameter, extend_schema

from core.mixins import AuthenticatedOrAnonymousAPIMixin
from master.api_descriptions import LocationSearch_GET
from master.selectors import search_locations
from master.serializers import LocationSearchSerializer
from rest_framework.response import Response
from rest_framework.views import APIView


class LocationSearchView(AuthenticatedOrAnonymousAPIMixin, APIView):
    """Search curated India locations for autocomplete suggestions."""

    @extend_schema(**LocationSearch_GET)
    def get(self, request):
        q = request.query_params.get("q", "")
        try:
            limit = int(request.query_params.get("limit", 10))
        except (TypeError, ValueError):
            limit = 10

        locations = search_locations(q, limit=limit)
        serializer = LocationSearchSerializer(locations, many=True)
        return Response(serializer.data)
