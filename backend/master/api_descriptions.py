from drf_spectacular.utils import OpenApiParameter

from master.serializers import LocationSearchSerializer

LocationSearch_GET = {
    "summary": "Search India location master for autocomplete suggestions",
    "description": (
        "Returns ranked location suggestions from the curated master table. "
        "Free-text values not in the master remain valid on save."
    ),
    "parameters": [
        OpenApiParameter(
            name="q",
            description="Search query (minimum 2 characters recommended)",
            required=False,
            type=str,
        ),
        OpenApiParameter(
            name="limit",
            description="Maximum number of suggestions (default 10, max 20)",
            required=False,
            type=int,
        ),
    ],
    "responses": {
        200: LocationSearchSerializer(many=True),
    },
}
