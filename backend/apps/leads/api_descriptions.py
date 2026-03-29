# leads/api_descriptions.py

from core.enums import LeadStatusChoice

LEADS_TAG = ["Leads"]

# Build clean enum list + label map (for nice description)
LEAD_STATUS_ENUM = [value for value, _label in LeadStatusChoice.choices]
LEAD_STATUS_LABELS = {value: label for value, label in LeadStatusChoice.choices}
LEAD_STATUS_HELP = ", ".join([f"{k} = {v}" for k, v in LEAD_STATUS_LABELS.items()])


# List Leads (GET)
LeadViewSet_GET = {
    "description": (
        "List leads. If user is authenticated, returns only the leads owned by that user. "
        "If anonymous, returns an empty list (testing mode)."
    ),
    "tags": LEADS_TAG,
}


# Create Lead (POST) - multipart/form-data
LeadViewSet_POST = {
    "description": (
        "Create a new lead. `owner` is set automatically from the logged-in user. "
        "`company_domain` is derived from the email domain."
    ),
    "request": {
        "multipart/form-data": {
            "type": "object",
            "properties": {
                "first_name": {"type": "string", "description": "Lead first name."},
                "last_name": {"type": "string", "description": "Lead last name (optional)."},
                "role": {"type": "string", "description": "HR / CEO / Manager / Freelancer (optional)."},
                "email": {"type": "string", "format": "email", "description": "Unique contact email."},
                "phone": {"type": "string", "description": "Phone number (optional)."},
                "company_name": {"type": "string", "description": "Company name (optional)."},
                "industry": {"type": "string", "description": "Industry (optional)."},
                "address": {"type": "string", "description": "Address (optional)."},
                "city": {"type": "string", "description": "City (optional)."},
                "country": {"type": "string", "description": "Country (optional)."},
                "timezone": {"type": "string", "description": "Timezone (optional)."},
                "lead_source": {
                    "type": "string",
                    "description": "Source (Microsoft Graph / Manual / Referral / WhatsApp / Other).",
                },
                "status": {
                    "type": "string",
                    "enum": LEAD_STATUS_ENUM,  # ✅ only values, clean dropdown [web:921]
                    "description": f"Lead status (optional). Allowed: {LEAD_STATUS_HELP}",
                },
                "referred_through": {"type": "string", "description": "Referred through (optional)."},
                "notes": {"type": "string", "description": "Additional notes (optional)."},
            },
            "required": ["first_name", "email"],
        }
    },
    "tags": LEADS_TAG,
}


# Retrieve Lead (GET by id)
LeadViewSet_id_GET = {
    "description": "Retrieve a lead by ID.",
    "tags": LEADS_TAG,
}


# Update Lead (PUT) - multipart/form-data
LeadViewSet_id_PUT = {
    "description": (
        "Update a lead by ID (full update). "
        "`company_domain` is re-derived from email if email changes."
    ),
    "request": LeadViewSet_POST["request"],
    "tags": LEADS_TAG,
}


# Partial Update Lead (PATCH) - multipart/form-data
LeadViewSet_id_PATCH = {
    "description": "Partially update a lead by ID. Only provided fields will be updated.",
    "request": {
        "multipart/form-data": {
            "type": "object",
            "properties": LeadViewSet_POST["request"]["multipart/form-data"]["properties"],
            "required": [],
        }
    },
    "tags": LEADS_TAG,
}


# Delete Lead (DELETE)
LeadViewSet_id_DELETE = {
    "description": "Delete a lead by ID.",
    "tags": LEADS_TAG,
}
