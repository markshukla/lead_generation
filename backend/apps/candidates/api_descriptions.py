from drf_spectacular.utils import OpenApiExample, OpenApiParameter

from apps.candidates.choices import CandidateSource, CandidateStatus


def _text_choices_openapi_property(choices_class, *, summary: str) -> dict:
    """OpenAPI string enum with labels, matching drf-spectacular ChoiceField output."""
    enum_lines = "\n".join(f"* `{value}` - {label}" for value, label in choices_class.choices)
    return {
        "type": "string",
        "enum": [value for value, _label in choices_class.choices],
        "description": f"{summary}\n\n{enum_lines}",
    }


# Shared multipart write body fields for Candidate and Bench Pool create/update APIs.
# Order matches CandidateCreateUpdateSerializer Meta.fields (write fields only).
CANDIDATE_WRITE_MULTIPART_PROPERTIES = {
    "full_name": {"type": "string", "description": "Candidate full name."},
    "primary_email": {
        "type": "string",
        "format": "email",
        "description": "Primary email (unique among active candidates).",
    },
    "secondary_emails": {
        "type": "array",
        "items": {"type": "string", "format": "email"},
        "description": "Optional list of secondary emails.",
    },
    "phone": {"type": "string", "description": "Phone number (optional)."},
    "current_location": {"type": "string", "description": "Current location (optional)."},
    "preferred_location": {"type": "string", "description": "Preferred location (optional)."},
    "current_title": {"type": "string", "description": "Current title (optional)."},
    "current_company": {"type": "string", "description": "Current company (optional)."},
    "linkedin_url": {
        "type": "string",
        "format": "uri",
        "description": "LinkedIn profile URL (optional).",
    },
    "github_url": {
        "type": "string",
        "format": "uri",
        "description": "GitHub profile URL (optional).",
    },
    "portfolio_url": {
        "type": "string",
        "format": "uri",
        "description": "Portfolio URL (optional).",
    },
    "status": _text_choices_openapi_property(
        CandidateStatus,
        summary="Candidate status (optional).",
    ),
    "source": _text_choices_openapi_property(
        CandidateSource,
        summary="Candidate source (optional).",
    ),
    "skills": {
        "type": "array",
        "items": {"type": "string"},
        "description": "Optional list of skills.",
    },
    "tags": {
        "type": "array",
        "items": {"type": "string"},
        "description": "Optional list of tags.",
    },
    "notice_period": {"type": "string", "description": "Notice period (optional)."},
    "expected_ctc": {"type": "string", "description": "Expected CTC (optional)."},
    "current_ctc": {"type": "string", "description": "Current CTC (optional)."},
    "years_of_experience": {"type": "string", "description": "Years of experience (optional)."},
    "resume": {
        "type": "string",
        "format": "binary",
        "description": "Resume file upload (optional).",
    },
    "offer_letter": {
        "type": "string",
        "format": "binary",
        "description": "Offer letter file upload (optional).",
    },
}


def build_candidate_write_multipart_request(*, required: list[str]) -> dict:
    return {
        "multipart/form-data": {
            "type": "object",
            "properties": CANDIDATE_WRITE_MULTIPART_PROPERTIES,
            "required": required,
        }
    }

CandidateAPIView_GET = {
    "description": "List candidates (lightweight fields).",
    "tags": ["Candidates"],
}

CandidateAPIView_POST = {
    "description": (
        "Create a candidate. Supports files (resume/offer_letter) and list fields "
        "(secondary_emails, skills, tags)."
    ),
    "request": build_candidate_write_multipart_request(required=["full_name", "primary_email"]),
    "tags": ["Candidates"],
}


CandidateAPIView_RETRIEVE = {
    "description": "Retrieve full candidate details by ID.",
    "tags": ["Candidates"],
}

CandidateAPIView_PUT = {
    "description": "Update a candidate (full update). Use multipart/form-data if sending files.",
    "request": build_candidate_write_multipart_request(required=["full_name", "primary_email"]),
    "tags": ["Candidates"],
}

CandidateAPIView_PATCH = {
    "description": "Partial update of a candidate. Use multipart/form-data if sending files.",
    "request": build_candidate_write_multipart_request(required=[]),
    "tags": ["Candidates"],
}

CandidateAPIView_DELETE = {
    "description": "Delete a candidate (soft-delete if your BaseModel uses is_active).",
    "tags": ["Candidates"],
}

CandidateAPIView_PARSE_RESUME = {
    "description": "Parse an uploaded PDF or DOCX resume and return autofill candidate fields without saving a candidate.",
    "request": {
        "multipart/form-data": {
            "type": "object",
            "properties": {
                "resume": {"type": "string", "format": "binary", "description": "Resume file to parse."},
            },
            "required": ["resume"],
        }
    },
    "tags": ["Candidates"],
}

CandidateAPIView_BULK_PARSE_RESUME = {
    "description": (
        "Parse multiple resumes in one request. Same autofill pipeline as parse-resume per file. "
        "Returns a list of results in upload order; individual files may fail without failing the whole request. "
        "Limits: RESUME_BULK_MAX_FILES (default 20), optional RESUME_BULK_MAX_TOTAL_BYTES when set.\n\n"
        "Swagger UI (Try it out): the schema uses an array of file parts. Each row in the form is ONE file only—"
        "choosing another file in the same row replaces the previous (that is how Swagger UI works, not the API). "
        "To upload several files: click **Add string item** until you have one row per file, then select a different "
        "file in each row, then Execute.\n\n"
        "From code or curl, repeat the same field name: "
        "`-F 'resumes=@/path/one.pdf' -F 'resumes=@/path/two.pdf'` (or HTML `<input name='resumes' multiple>`)."
    ),
    "request": {
        "multipart/form-data": {
            "type": "object",
            "properties": {
                "resumes": {
                    "type": "array",
                    "items": {"type": "string", "format": "binary"},
                    "minItems": 1,
                    "description": (
                        "One file per array entry in this UI. In Swagger, add one item per file (Add string item). "
                        "In HTTP, send multiple parts all named `resumes` (see operation description)."
                    ),
                },
            },
            "required": ["resumes"],
        }
    },
    "tags": ["Candidates"],
}

CandidateAPIView_RESUME_BULK_UPLOAD = {
    "description": (
        "Complete resume bulk upload: mark draft-import candidates as completed. "
        "Only candidates visible to the current user, in `draft` bulk_import_state, "
        "and whose id is in `candidate_ids` are updated. "
        "Idempotent: a second call returns updated: 0 for already-completed rows."
    ),
    "request": {
        "application/json": {
            "type": "object",
            "properties": {
                "candidate_ids": {
                    "type": "array",
                    "items": {"type": "integer", "minimum": 1},
                    "description": (
                        "Server ids of candidates from the bulk upload session to mark completed "
                        "(typically every draft saved in the current flow)."
                    ),
                },
            },
        }
    },
    "tags": ["Candidates"],
}

CandidateAPIView_BEST_MATCH = {
    "summary": "Best match filter values",
    "description": (
        "Distinct string values for filter autosuggest fields "
        "(same visibility as list). Path: best-match."
    ),
    "tags": ["Candidates"],
    "parameters": [
        OpenApiParameter(
            name="field",
            type=str,
            location=OpenApiParameter.QUERY,
            required=True,
            description="One of: full_name, designation, skill, notice_period",
            examples=[
                OpenApiExample("full_name", value="full_name", summary="Full name"),
                OpenApiExample("designation", value="designation", summary="Designation"),
                OpenApiExample("skill", value="skill", summary="Skill"),
                OpenApiExample("notice_period", value="notice_period", summary="Notice period"),
            ],
        ),
        OpenApiParameter(
            name="q",
            type=str,
            location=OpenApiParameter.QUERY,
            required=True,
            description="Substring (minimum 2 characters).",
            examples=[
                OpenApiExample("name_prefix", value="Jo", summary="Name prefix"),
                OpenApiExample("skill_substring", value="python", summary="Skill substring"),
            ],
        ),
        OpenApiParameter(
            name="limit",
            type=int,
            location=OpenApiParameter.QUERY,
            required=False,
            description="Max suggestions (default 10, max 25).",
            examples=[
                OpenApiExample("ten", value=10, summary="Typical"),
                OpenApiExample("twenty_five", value=25, summary="Maximum"),
            ],
        ),
    ],
}

CandidateAPIView_SCORE = {
    "description": (
        "Upload a resume to get an instant general ATS profile score. "
        "Does not save to database."
    ),
    "request": {
        "multipart/form-data": {
            "type": "object",
            "properties": {
                "resume": {
                    "type": "string",
                    "format": "binary",
                    "description": "Resume file to parse and score.",
                },
            },
            "required": ["resume"],
        }
    },
    "tags": ["Candidates"],
}

CandidateAPIView_SCORE_JD = {
    "description": (
        "Upload a resume and job description to get an instant match-based ATS score. "
        "Does not save to database."
    ),
    "request": {
        "multipart/form-data": {
            "type": "object",
            "properties": {
                "resume": {
                    "type": "string",
                    "format": "binary",
                    "description": "Resume file to parse and score.",
                },
                "jd": {
                    "type": "string",
                    "format": "binary",
                    "description": "Job Description file (optional if jd_text provided).",
                },
                "jd_text": {
                    "type": "string",
                    "description": "Job Description plain text (optional alternative to jd file).",
                },
            },
            "required": ["resume"],
        }
    },
    "tags": ["Candidates"],
}
