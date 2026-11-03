from apps.jobs.job_refer_link_validation import MAX_JOB_REFER_LINKS

# jobs/api_descriptions.py

from core import enums
from core.openapi_schema import MULTIPART_FORM_DATA, openapi_multipart_request

JOBS_TAG = ["Job Descriptions"]
LINKEDIN_JOB_EXAMPLE = "https://linkedin.com/jobs/view/123"

# ViewSet filter config
SEARCH_FIELDS = ["client_job_designation", "industry_designation", "job_location", "lead__company_name"]
ORDERING_FIELDS = ["created_at", "updated_at", "last_activity_at", "salary_min", "salary_max", "experience_min"]

JOB_TYPE_ENUM = [value for value, _label in enums.JobTypeChoice.choices]
JOB_TYPE_LABELS = {value: label for value, label in enums.JobTypeChoice.choices}
JOB_TYPE_HELP = ", ".join([f"{k} = {v}" for k, v in JOB_TYPE_LABELS.items()])

JOB_STATUS_ENUM = [value for value, _label in enums.JobStatusChoice.choices]


# List Job Descriptions (GET)
JobDescriptionViewSet_GET = {
    "description": (
        "List job descriptions. Archived jobs are hidden by default. "
        "Use `?show_archived=true` to include archived jobs, or `?archived_only=true` "
        "to list archived jobs only (`archived_only` wins when both are set)."
    ),
    "tags": JOBS_TAG,
}

# Create Job Description (POST) - multipart/form-data
JobDescriptionViewSet_POST = {
    "description": (
        "Create a job description for a client. "
        "`lead` is the client ID (required). `jd_description` supports file upload."
    ),
    "request": openapi_multipart_request(
        properties={
                "lead": {"type": "integer", "description": "Client ID (required)."},
                "client_job_id": {
                    "type": "integer",
                    "nullable": True,
                    "description": "Client requisition / ATS opening ID when the client provides one; omit or null to auto-assign the next number for that company.",
                },
                "client_job_designation": {"type": "string", "description": "Client job designation (optional)."},
                "industry_designation": {"type": "string", "description": "Industry designation (optional)."},
                "salary_min": {"type": "integer", "description": "Minimum salary (optional)."},
                "salary_max": {"type": "integer", "description": "Maximum salary (optional)."},
                "salary_currency": {"type": "string", "description": "Currency (optional), e.g. INR, USD."},
                "experience_min": {"type": "integer", "description": "Minimum experience (optional)."},
                "experience_max": {"type": "integer", "description": "Maximum experience (optional)."},
                "job_location": {"type": "string", "description": "Job location (optional)."},
                "job_type": {
                    "type": "string",
                    "enum": JOB_TYPE_ENUM,
                    "description": f"Job type (optional). Allowed: {JOB_TYPE_HELP}",
                },
                "status": {
                    "type": "string",
                    "enum": JOB_STATUS_ENUM,
                    "description": "Job status (optional). Default: open.",
                },
                "jd_description": {
                    "type": "string",
                    "format": "binary",
                    "description": "JD file upload (optional).",
                },
                "tags": {
                    "type": "array",
                    "items": {"type": "string", "maxLength": 100},
                    "description": "Internal tags for this posting (optional).",
                },
                "mandatory_skills": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Structured must-have skills parsed or entered from the JD.",
                },
                "optional_skills": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Structured nice-to-have skills parsed or entered from the JD.",
                },
                "key_responsibilities": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Structured responsibilities parsed or entered from the JD.",
                },
                "job_refer_links": {
                    "type": "array",
                    "maxItems": MAX_JOB_REFER_LINKS,
                    "items": {
                        "type": "string",
                        "maxLength": 2048,
                        "description": (
                            "External http/https URL. Bare domains are normalized to https:// "
                            "(e.g. linkedin.com/jobs/123 → https://linkedin.com/jobs/123). "
                            "Duplicates differing only by host case or trailing slash are collapsed."
                        ),
                        "examples": [
                            LINKEDIN_JOB_EXAMPLE,
                            "company.com/careers/senior-engineer",
                        ],
                    },
                    "description": (
                        f"Optional external posting URLs (max {MAX_JOB_REFER_LINKS}). "
                        "Only http and https schemes are accepted. "
                        "Rejected examples: ftp://, mailto:, javascript:, data:, file:."
                    ),
                    "example": [
                        LINKEDIN_JOB_EXAMPLE,
                        "https://company.com/careers/senior-engineer",
                    ],
                },
        },
        required=["lead"],
    ),
    "tags": JOBS_TAG,
}

# Retrieve Job Description (GET by id)
JobDescriptionViewSet_id_GET = {
    "description": "Retrieve a job description by ID.",
    "tags": JOBS_TAG,
}

# Update Job Description (PUT) - multipart/form-data
JobDescriptionViewSet_id_PUT = {
    "description": "Update a job description by ID (full update).",
    "request": JobDescriptionViewSet_POST["request"],
    "tags": JOBS_TAG,
}

# Partial Update Job Description (PATCH) - multipart/form-data
JobDescriptionViewSet_id_PATCH = {
    "description": "Partially update a job description by ID.",
    "request": openapi_multipart_request(
        properties=JobDescriptionViewSet_POST["request"][MULTIPART_FORM_DATA]["properties"],
        required=[],
    ),
    "tags": JOBS_TAG,
}

# Delete Job Description (DELETE)
JobDescriptionViewSet_id_DELETE = {
    "description": "Delete a job description by ID.",
    "tags": JOBS_TAG,
}
