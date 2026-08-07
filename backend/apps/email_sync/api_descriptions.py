from drf_spectacular.utils import extend_schema

from apps.email_sync.serializers import EmailLogSerializer

TAG_EMAIL_SYNC = ["Email Sync"]
TAG_LINKEDIN_RAW_DATA = ["LinkedIn Raw Data"]

_OUTLOOK_SYNC_DESCRIPTION = (
    "Trigger Outlook sync via Microsoft Graph delta API. "
    "Tuning is controlled only via .env: OUTLOOK_SYNC_MODE, OUTLOOK_MAX_PAGES_PER_SYNC, "
    "OUTLOOK_SYNC_AUTO_PAGINATE, OUTLOOK_SYNC_MAX_ROUNDS_PER_REQUEST, OUTLOOK_PAGE_SIZE, "
    "EMAIL_SYNC_MAX_REVISIONS, OUTLOOK_INBOX_FOLDER, OUTLOOK_SENT_FOLDER. "
    "Sync auto-paginates until coverage_complete=true when OUTLOOK_SYNC_AUTO_PAGINATE=True. "
    "Prior subject/body is preserved in metadata.revisions when Graph reports content changes. "
    "Optional request body matches EmailLog schema and is ignored by sync."
)


def _extend_schema_viewset_crud(*, tag: str, resource_name: str, list_description: str | None = None) -> dict:
    """Build standard list/retrieve/create/update/destroy extend_schema entries."""
    tags = [tag]
    return {
        "list": extend_schema(
            tags=tags,
            summary=f"List {resource_name}",
            **({"description": list_description} if list_description else {}),
        ),
        "retrieve": extend_schema(tags=tags, summary=f"Retrieve {resource_name}"),
        "create": extend_schema(tags=tags, summary=f"Create {resource_name}"),
        "update": extend_schema(tags=tags, summary=f"Update {resource_name} (PUT)"),
        "partial_update": extend_schema(tags=tags, summary=f"Update {resource_name} (PATCH)"),
        "destroy": extend_schema(tags=tags, summary=f"Delete {resource_name}"),
    }


EMAIL_LOG_VIEWSET_SCHEMA = {
    **_extend_schema_viewset_crud(tag=TAG_EMAIL_SYNC[0], resource_name="email logs"),

    # OUTLOOK
    "sync_outlook_inbox": extend_schema(
        tags=TAG_EMAIL_SYNC,
        summary="Sync Outlook Inbox",
        description=_OUTLOOK_SYNC_DESCRIPTION,
        request=EmailLogSerializer,
    ),

    "sync_outlook_sent": extend_schema(
        tags=TAG_EMAIL_SYNC,
        summary="Sync Outlook Sent",
        description=_OUTLOOK_SYNC_DESCRIPTION,
        request=EmailLogSerializer,
    ),

    # GMAIL
    "sync_gmail_inbox": extend_schema(
        tags=TAG_EMAIL_SYNC,
        summary="Sync Gmail Inbox",
        description="Fetch emails from Gmail Inbox",
    ),

    "sync_gmail_sent": extend_schema(
        tags=TAG_EMAIL_SYNC,
        summary="Sync Gmail Sent",
        description="Fetch emails from Gmail Sent",
    ),
}


LINKEDIN_SCHEMA = _extend_schema_viewset_crud(
    tag=TAG_LINKEDIN_RAW_DATA[0],
    resource_name="LinkedIn raw data",
    list_description="Retrieve a list of raw LinkedIn data entries.",
)
LINKEDIN_SCHEMA["retrieve"] = extend_schema(
    tags=TAG_LINKEDIN_RAW_DATA,
    summary="Retrieve LinkedIn raw data",
    description="Get details of a specific LinkedIn data entry.",
)
LINKEDIN_SCHEMA["create"] = extend_schema(
    tags=TAG_LINKEDIN_RAW_DATA,
    summary="Create LinkedIn raw data",
    description="Add a new LinkedIn raw data entry.",
)
