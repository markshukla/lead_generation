CandidateAPIView_GET = {
    "description": "List candidates (lightweight fields).",
    "tags": ["Candidates"],
}

CandidateAPIView_POST = {
    "description": "Create a candidate. Supports files (resume/offer_letter) and list fields (secondary_emails, skills, tags).",
    "request": {
        "multipart/form-data": {
            "type": "object",
            "properties": {
                "full_name": {"type": "string", "description": "Candidate full name."},
                "primary_email": {"type": "string", "format": "email", "description": "Primary email (unique among active candidates)."},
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
                "linkedin_url": {"type": "string", "format": "uri", "description": "LinkedIn profile URL (optional)."},
                "github_url": {"type": "string", "format": "uri", "description": "GitHub profile URL (optional)."},
                "portfolio_url": {"type": "string", "format": "uri", "description": "Portfolio URL (optional)."},
                "status": {"type": "string", "description": "Candidate status (optional)."},
                "source": {"type": "string", "description": "Candidate source (optional)."},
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
                "notes": {"type": "string", "description": "Notes (optional)."},
                "notice_period": {"type": "string", "description": "Notice period (optional)."},
                "expected_ctc": {"type": "string", "description": "Expected CTC (optional)."},
                "current_ctc": {"type": "string", "description": "Current CTC (optional)."},
                "years_of_experience": {"type": "string", "description": "Years of experience (optional)."},
                "resume": {"type": "string", "format": "binary", "description": "Resume file upload (optional)."},
                "offer_letter": {"type": "string", "format": "binary", "description": "Offer letter file upload (optional)."},
            },
            "required": ["full_name", "primary_email"],
        }
    },
    "tags": ["Candidates"],
}


CandidateAPIView_RETRIEVE = {
    "description": "Retrieve full candidate details by ID.",
    "tags": ["Candidates"],
}

CandidateAPIView_PUT = {
    "description": "Update a candidate (full update). Use multipart/form-data if sending files.",
    "request": {
        "multipart/form-data": {
            "type": "object",
            "properties": {
                # same as POST (you can reuse CandidateAPIView_POST['request']['multipart/form-data']['properties'])
            },
            "required": ["full_name", "primary_email"],
        }
    },
    "tags": ["Candidates"],
}

CandidateAPIView_PATCH = {
    "description": "Partial update of a candidate. Use multipart/form-data if sending files.",
    "request": {
        "multipart/form-data": {
            "type": "object",
            "properties": {
                # same as POST, but nothing is required for PATCH
            },
            "required": [],
        }
    },
    "tags": ["Candidates"],
}

CandidateAPIView_DELETE = {
    "description": "Delete a candidate (soft-delete if your BaseModel uses is_active).",
    "tags": ["Candidates"],
}
