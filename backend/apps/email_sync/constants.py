"""
Shared configuration for email sync providers.

Tunable limits (page size, batch size, body length) live in Django settings / .env
— see config/settings/base.py (OUTLOOK_PAGE_SIZE, etc.).
"""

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
GRAPH_RETRYABLE_STATUS_CODES = {429, 503, 504}

# Graph delta message fields (no $expand=attachments — lightweight sync)
GRAPH_DELTA_SELECT_FIELDS = (
    "id,conversationId,from,toRecipients,ccRecipients,bccRecipients,subject,body,"
    "receivedDateTime,sentDateTime,hasAttachments,isRead,internetMessageHeaders"
)

OUTLOOK_AUTH_CONFIG_MESSAGE = (
    "Outlook client-credentials auth is not configured. "
    "Set AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET, and OUTLOOK_MAILBOX in .env. "
    "Ensure Graph application permissions are granted with admin consent."
)

# Candidate identity index — ORM field names (extend when new columns exist)
CANDIDATE_IDENTITY_ORM_FIELDS = ("primary_email", "secondary_emails")

# Default LinkedIn JSON keys when settings.CANDIDATE_MATCH_LINKEDIN_JSON_EMAIL_KEYS is unset
DEFAULT_LINKEDIN_EMAIL_JSON_KEYS = ("email", "email_address", "work_email", "personal_email")
