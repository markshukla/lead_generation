from drf_spectacular.utils import extend_schema
from communication.serializers import EmailLogSerializer

EMAIL_LOG_VIEWSET_SCHEMA = {
    "list": extend_schema(
        tags=["Outlook Email Logs"],
        summary="List email logs",
        description="Returns paginated list of email logs ordered by sent_at desc.",
        responses={200: EmailLogSerializer(many=True)},
    ),
    "retrieve": extend_schema(
        tags=["Outlook Email Logs"],
        summary="Retrieve email log",
        description="Retrieve a single email log by id.",
        responses={200: EmailLogSerializer},
    ),
    "create": extend_schema(
        tags=["Outlook Email Logs"],
        summary="Create email log",
        description="Create a new email log record.",
        request=EmailLogSerializer,
        responses={201: EmailLogSerializer},
    ),
    "update": extend_schema(
        tags=["Outlook Email Logs"],
        summary="Update email log (PUT)",
        request=EmailLogSerializer,
        responses={200: EmailLogSerializer},
    ),
    "partial_update": extend_schema(
        tags=["Outlook Email Logs"],
        summary="Update email log (PATCH)",
        request=EmailLogSerializer,
        responses={200: EmailLogSerializer},
    ),
    "destroy": extend_schema(
        tags=["Outlook Email Logs"],
        summary="Delete email log",
        description="Deletes an email log by id.",
        responses={204: None},
    ),
    "sync": extend_schema(
        tags=["Outlook Email Sync"],
        summary="Sync inbox emails from Microsoft Graph",
        description=(
            "Fetches emails from a folder (default: Inbox) and saves new emails into DB. "
            "Optionally limit pagination with max_pages."
        ),
        request={
            "application/json": {
                "type": "object",
                "properties": {
                    "folder": {"type": "string", "default": "Inbox"},
                    "max_pages": {"type": "integer", "nullable": True},
                },
            }
        },
        responses={
            200: {
                "type": "object",
                "properties": {
                    "status": {"type": "string"},
                    "message": {"type": "string"},
                    "total_emails_in_db": {"type": "integer"},
                },
            }
        },
    ),
    "sync_sent": extend_schema(
        tags=["Outlook Email Sync"],
        summary="Sync SentItems emails from Microsoft Graph",
        description="Fetches emails from SentItems and saves new emails into DB.",
        request={
            "application/json": {
                "type": "object",
                "properties": {
                    "max_pages": {"type": "integer", "nullable": True},
                },
            }
        },
        responses={
            200: {
                "type": "object",
                "properties": {
                    "status": {"type": "string"},
                    "message": {"type": "string"},
                    "total_emails_in_db": {"type": "integer"},
                },
            }
        },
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

