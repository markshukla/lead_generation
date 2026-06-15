from drf_spectacular.utils import extend_schema

from apps.email_sync.serializers import EmailLogSerializer

_OUTLOOK_SYNC_DESCRIPTION = (
    "Trigger Outlook sync via Microsoft Graph delta API. "
    "Tuning is controlled only via .env: OUTLOOK_SYNC_MODE, OUTLOOK_MAX_PAGES_PER_SYNC, "
    "OUTLOOK_SYNC_AUTO_PAGINATE, OUTLOOK_SYNC_MAX_ROUNDS_PER_REQUEST, OUTLOOK_PAGE_SIZE, "
    "EMAIL_SYNC_MAX_REVISIONS, OUTLOOK_INBOX_FOLDER, OUTLOOK_SENT_FOLDER. "
    "Sync auto-paginates until coverage_complete=true when OUTLOOK_SYNC_AUTO_PAGINATE=True. "
    "Prior subject/body is preserved in metadata.revisions when Graph reports content changes. "
    "Optional request body matches EmailLog schema and is ignored by sync."
)

EMAIL_LOG_VIEWSET_SCHEMA = {

    # CRUD
    "list": extend_schema(tags=["Email Sync"], summary="List email logs"),
    "retrieve": extend_schema(tags=["Email Sync"], summary="Retrieve email log"),
    "create": extend_schema(tags=["Email Sync"], summary="Create email log"),
    "update": extend_schema(tags=["Email Sync"], summary="Update email log (PUT)"),
    "partial_update": extend_schema(tags=["Email Sync"], summary="Update email log (PATCH)"),
    "destroy": extend_schema(tags=["Email Sync"], summary="Delete email log"),

    # OUTLOOK
    "sync_outlook_inbox": extend_schema(
        tags=["Email Sync"],
        summary="Sync Outlook Inbox",
        description=_OUTLOOK_SYNC_DESCRIPTION,
        request=EmailLogSerializer,
    ),

    "sync_outlook_sent": extend_schema(
        tags=["Email Sync"],
        summary="Sync Outlook Sent",
        description=_OUTLOOK_SYNC_DESCRIPTION,
        request=EmailLogSerializer,
    ),

    # GMAIL
    "sync_gmail_inbox": extend_schema(
        tags=["Email Sync"],
        summary="Sync Gmail Inbox",
        description="Fetch emails from Gmail Inbox",
    ),

    "sync_gmail_sent": extend_schema(
        tags=["Email Sync"],
        summary="Sync Gmail Sent",
        description="Fetch emails from Gmail Sent",
    ),
}




# 1. Define the schema to fix the tag and summaries
LINKEDIN_SCHEMA = {
    "list": extend_schema(
        tags=["LinkedIn Raw Data"],
        summary="List LinkedIn raw data",
        description="Retrieve a list of raw LinkedIn data entries.",
    ),
    "retrieve": extend_schema(
        tags=["LinkedIn Raw Data"],
        summary="Retrieve LinkedIn raw data",
        description="Get details of a specific LinkedIn data entry.",
    ),
    "create": extend_schema(
        tags=["LinkedIn Raw Data"],
        summary="Create LinkedIn raw data",
        description="Add a new LinkedIn raw data entry.",
    ),
    "update": extend_schema(
        tags=["LinkedIn Raw Data"],
        summary="Update LinkedIn raw data (PUT)",
    ),
    "partial_update": extend_schema(
        tags=["LinkedIn Raw Data"],
        summary="Update LinkedIn raw data (PATCH)",
    ),
    "destroy": extend_schema(
        tags=["LinkedIn Raw Data"],
        summary="Delete LinkedIn raw data",
    ),
}
