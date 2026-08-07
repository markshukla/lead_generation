from drf_spectacular.utils import OpenApiParameter

from core.openapi_schema import openapi_error_400_schema

GoogleMapLocationSearchExtender_GET = {
    "summary": "Search Google Places for location suggestions",
    "description": "Search autocomplete suggestions from Google Places API, returns up to 10 location descriptions only.",
    "parameters": [
        OpenApiParameter(
            name="input",
            description="The text input to search (e.g. 'new')",
            required=True,
            type=str
        ),
    ],
    "responses": {
        "200": {
            "description": "List of location descriptions",
            "schema": {
                "type": "array",
                "items": {"type": "string"},
                "example": ["New York, NY, USA", "New Delhi, Delhi, India"]
            }
        },
        "400": openapi_error_400_schema(
            description="Bad request - missing input parameter or API error",
        ),
    }
}
