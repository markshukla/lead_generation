# leads/api_descriptions.py
# User-facing name is Client; API path remains /leads/.

from core.enums import LeadStatusChoice
from core.openapi_schema import MULTIPART_FORM_DATA, PHONE_OPTIONAL_DESC, openapi_multipart_request, openapi_string_property

CLIENTS_TAG = ["Clients"]

# Build clean enum list + label map (for nice description)
LEAD_STATUS_ENUM = [value for value, _label in LeadStatusChoice.choices]
LEAD_STATUS_LABELS = {value: label for value, label in LeadStatusChoice.choices}
LEAD_STATUS_HELP = ", ".join([f"{k} = {v}" for k, v in LEAD_STATUS_LABELS.items()])


# List Clients (GET)
LeadViewSet_GET = {
    "description": (
        "List clients. If user is authenticated, returns only the clients owned by that user. "
        "If anonymous, returns an empty list (testing mode)."
    ),
    "tags": CLIENTS_TAG,
}


# Create Client (POST) - multipart/form-data
LeadViewSet_POST = {
    "description": (
        "Create a new client. `owner` is set automatically from the logged-in user. "
        "`company_domain` is derived from the email domain."
    ),
    "request": openapi_multipart_request(
        properties={
                "first_name": openapi_string_property("Client first name."),
                "last_name": openapi_string_property("Client last name (optional)."),
                "role": openapi_string_property("HR / CEO / Manager / Freelancer (optional)."),
                "email": openapi_string_property("Unique contact email.", fmt="email"),
                "phone": openapi_string_property(PHONE_OPTIONAL_DESC),
                "company_name": openapi_string_property("Company name (optional)."),
                "industry": openapi_string_property("Industry (optional)."),
                "address": openapi_string_property("Address (optional)."),
                "city": openapi_string_property("City (optional)."),
                "country": openapi_string_property("Country (optional)."),
                "timezone": openapi_string_property("Timezone (optional)."),
                "lead_source": openapi_string_property(
                    "Source (Microsoft Graph / Manual / Referral / WhatsApp / Other).",
                ),
                "status": {
                    "type": "string",
                    "enum": LEAD_STATUS_ENUM,
                    "description": f"Client status (optional). Allowed: {LEAD_STATUS_HELP}",
                },
                "referred_through": openapi_string_property("Referred through (optional)."),
                "notes": openapi_string_property("Additional notes (optional)."),
        },
        required=["first_name", "email"],
    ),
    "tags": CLIENTS_TAG,
}


# Retrieve Client (GET by id)
LeadViewSet_id_GET = {
    "description": "Retrieve a client by ID.",
    "tags": CLIENTS_TAG,
}


# Update Client (PUT) - multipart/form-data
LeadViewSet_id_PUT = {
    "description": (
        "Update a client by ID (full update). "
        "`company_domain` is re-derived from email if email changes."
    ),
    "request": LeadViewSet_POST["request"],
    "tags": CLIENTS_TAG,
}


# Partial Update Client (PATCH) - multipart/form-data
LeadViewSet_id_PATCH = {
    "description": "Partially update a client by ID. Only provided fields will be updated.",
    "request": openapi_multipart_request(
        properties=LeadViewSet_POST["request"][MULTIPART_FORM_DATA]["properties"],
        required=[],
    ),
    "tags": CLIENTS_TAG,
}


# Delete Client (DELETE)
LeadViewSet_id_DELETE = {
    "description": "Delete a client by ID.",
    "tags": CLIENTS_TAG,
}
