"""
OpenAPI request schemas for Bench Pool endpoints.

Reuses Candidate multipart write field definitions so Swagger UI stays consistent.
"""

from apps.candidates.api_descriptions import CANDIDATE_WRITE_MULTIPART_PROPERTIES
from core.openapi_schema import openapi_multipart_request

BENCH_POOL_TITLE = "Bench Pool"
BENCHPOOL_PHONE_EXAMPLE = "+911234567890"
BENCHPOOL_ADDITIONAL_INFORMATION_EXAMPLE = (
    '{"remarks":"Available immediately","preferred_location":"Bangalore","experience":"5 years"}'
)


def build_benchpool_write_multipart_request(*, required: list[str]) -> dict:
    properties = dict(CANDIDATE_WRITE_MULTIPART_PROPERTIES)
    properties["phone"] = {
        "type": "string",
        "description": (
            "Optional national or international phone number.\n\n"
            f"Example: `{BENCHPOOL_PHONE_EXAMPLE}`"
        ),
        "example": BENCHPOOL_PHONE_EXAMPLE,
    }
    properties["additional_information"] = {
        "type": "string",
        "description": (
            "Optional JSON object string. Leave empty to store `{}`.\n\n"
            "Examples:\n"
            '* `{}`\n'
            '* `{"remarks":"Available immediately"}`\n'
            '* `{"skills":["Python","Django"]}`\n\n'
            f"Example: `{BENCHPOOL_ADDITIONAL_INFORMATION_EXAMPLE}`"
        ),
        "example": BENCHPOOL_ADDITIONAL_INFORMATION_EXAMPLE,
    }
    return openapi_multipart_request(properties=properties, required=required)


BenchPoolAPIView_GET = {
    "description": "List bench pool candidates (lightweight fields).",
    "tags": [BENCH_POOL_TITLE],
}

BenchPoolAPIView_RETRIEVE = {
    "description": "Retrieve full bench pool candidate details by ID.",
    "tags": [BENCH_POOL_TITLE],
}

BenchPoolAPIView_POST = {
    "description": (
        "Create a bench pool candidate. Supports files (resume/offer_letter) and list fields "
        "(secondary_emails, skills, tags)."
    ),
    "request": build_benchpool_write_multipart_request(required=["full_name", "primary_email"]),
    "tags": [BENCH_POOL_TITLE],
}

BenchPoolAPIView_PUT = {
    "description": "Update a bench pool candidate (full update). Use multipart/form-data if sending files.",
    "request": build_benchpool_write_multipart_request(required=["full_name", "primary_email"]),
    "tags": [BENCH_POOL_TITLE],
}

BenchPoolAPIView_PATCH = {
    "description": "Partial update of a bench pool candidate. Use multipart/form-data if sending files.",
    "request": build_benchpool_write_multipart_request(required=[]),
    "tags": [BENCH_POOL_TITLE],
}

BenchPoolAPIView_DELETE = {
    "description": "Delete a bench pool candidate.",
    "tags": [BENCH_POOL_TITLE],
}
