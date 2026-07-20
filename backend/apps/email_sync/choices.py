from django.db import models


class BulkEmailBatchStatus(models.TextChoices):
    QUEUED = "queued", "Queued"
    PROCESSING = "processing", "Processing"
    COMPLETED = "completed", "Completed"
    PARTIAL = "partial", "Partial"
    FAILED = "failed", "Failed"
    CANCELLED = "cancelled", "Cancelled"


class BulkEmailRecipientStatus(models.TextChoices):
    QUEUED = "queued", "Queued"
    SENDING = "sending", "Sending"
    SENT = "sent", "Sent"
    FAILED = "failed", "Failed"
    SKIPPED = "skipped", "Skipped"


class BulkEmailMergeMode(models.TextChoices):
    PER_CANDIDATE = "per_candidate", "Per candidate coordinator"
    SELECTED_COORDINATOR = "selected_coordinator", "Selected coordinator"


class BulkEmailSkipReason(models.TextChoices):
    MISSING_EMAIL = "MISSING_EMAIL", "Missing email"
    INVALID_EMAIL = "INVALID_EMAIL", "Invalid email"
    MISSING_RESUME = "MISSING_RESUME", "Missing resume"
    MISSING_JD = "MISSING_JD", "Missing JD"
    DUPLICATE_IN_BATCH = "DUPLICATE_IN_BATCH", "Duplicate in batch"


class BulkEmailErrorCode(models.TextChoices):
    INVALID_EMAIL = "INVALID_EMAIL", "Invalid email"
    MISSING_EMAIL = "MISSING_EMAIL", "Missing email"
    MISSING_RESUME = "MISSING_RESUME", "Missing resume"
    JD_NOT_FOUND = "JD_NOT_FOUND", "JD not found"
    ATTACHMENT_UNAVAILABLE = "ATTACHMENT_UNAVAILABLE", "Attachment unavailable"
    GRAPH_AUTH_FAILED = "GRAPH_AUTH_FAILED", "Graph auth failed"
    GRAPH_API_ERROR = "GRAPH_API_ERROR", "Graph API error"
    GRAPH_TIMEOUT = "GRAPH_TIMEOUT", "Graph timeout"
    RATE_LIMITED = "RATE_LIMITED", "Rate limited"
    ATTACHMENT_TOO_LARGE = "ATTACHMENT_TOO_LARGE", "Attachment too large"
    MERGE_ERROR = "MERGE_ERROR", "Merge error"
    EMAIL_NOT_CONFIGURED = "EMAIL_NOT_CONFIGURED", "Email not configured"
    UNKNOWN_ERROR = "UNKNOWN_ERROR", "Unknown error"
