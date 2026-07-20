"""
Shared configuration for email sync providers.

Tunable limits (page size, batch size, body length) live in Django settings / .env
— see config/settings/base.py (OUTLOOK_PAGE_SIZE, etc.).
"""

from apps.email_sync.config.constants import (
    build_outlook_auth_config_message,
    OUTLOOK_GRAPH_REQUIRED_SETTINGS,
)

GRAPH_API_BASE_URL = "https://graph.microsoft.com/v1.0"

# Client credentials flow — application permissions via .default scope.
OUTLOOK_APP_SCOPE = ["https://graph.microsoft.com/.default"]

GMAIL_OAUTH_SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.modify",
]

LINKEDIN_ATTACHMENT_EXTENSIONS = {".csv", ".xlsx", ".xls"}

GRAPH_REQUEST_TIMEOUT = 30
GRAPH_MAX_RETRIES = 3
GRAPH_RETRYABLE_STATUS_CODES = {429, 502, 503, 504}

# Graph delta message fields (no $expand=attachments — lightweight sync)
GRAPH_DELTA_SELECT_FIELDS = (
    "id,conversationId,from,toRecipients,ccRecipients,bccRecipients,subject,body,"
    "receivedDateTime,sentDateTime,hasAttachments,isRead,internetMessageHeaders"
)

OUTLOOK_AUTH_CONFIG_MESSAGE = build_outlook_auth_config_message()

# Candidate identity index — ORM field names (extend when new columns exist)
CANDIDATE_IDENTITY_ORM_FIELDS = ("primary_email", "secondary_emails")

# Default LinkedIn JSON keys when settings.CANDIDATE_MATCH_LINKEDIN_JSON_EMAIL_KEYS is unset
DEFAULT_LINKEDIN_EMAIL_JSON_KEYS = ("email", "email_address", "work_email", "personal_email")

# Bulk email V1
BULK_EMAIL_MAX_RECIPIENTS = 200
BULK_EMAIL_SUPPORTED_ATTACHMENT_TYPES = ("resume", "jd")
BULK_EMAIL_ATTACHMENT_MAX_BYTES = 3 * 1024 * 1024
BULK_EMAIL_TOTAL_ATTACHMENT_MAX_BYTES = 6 * 1024 * 1024
BULK_EMAIL_MERGE_TAG_ALLOWLIST = frozenset(
    {
        "candidate_name",
        "candidate_email",
        "candidate_phone",
        "job_title",
        "job_location",
        "salary",
        "company_name",
        "company_website",
        "recruiter_name",
        "recruiter_email",
        "interview_date",
        "interview_time",
        "meeting_link",
        "joining_date",
        "offer_amount",
    }
)
BULK_EMAIL_RECRUITER_FALLBACK_NAME = "Recruitment Team"
BULK_EMAIL_STALE_SENDING_SECONDS = 900
BULK_EMAIL_SEND_RATE = "12/minute"
BULK_EMAIL_PREVIEW_RATE = "60/minute"
