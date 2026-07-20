import os

from apps.candidates.models import Candidate
from apps.email_sync.constants import BULK_EMAIL_ATTACHMENT_MAX_BYTES
from apps.email_sync.models import BulkEmailBatch
from apps.email_sync.services.bulk_email_custom_attachment_service import (
    BulkEmailAttachmentLoadError,
    BulkEmailCustomAttachmentService,
)
from apps.email_sync.services.bulk_email_upload_config import get_bulk_email_upload_config
from apps.email_sync.services.email_sender import OutboundAttachment
from apps.jobs.models import JobDescription

MAX_ATTACHMENT_BYTES = BULK_EMAIL_ATTACHMENT_MAX_BYTES


def _merged_total_limit_bytes() -> int:
    config = get_bulk_email_upload_config()
    return int(config["max_total_size_bytes"])


def _safe_filename(name: str, fallback: str) -> str:
    base = (name or "").strip() or fallback
    return os.path.basename(base.replace("\\", "/"))


def load_resume_attachment(candidate: Candidate) -> tuple[OutboundAttachment | None, str | None]:
    if not candidate.resume:
        return None, "MISSING_RESUME"
    try:
        with candidate.resume.open("rb") as handle:
            content = handle.read()
    except Exception:
        return None, "MISSING_RESUME"
    if not content or len(content) > MAX_ATTACHMENT_BYTES:
        return None, "ATTACHMENT_TOO_LARGE"
    filename = _safe_filename(candidate.resume.name, f"resume_{candidate.pk}.pdf")
    return OutboundAttachment(name=filename, content_bytes=content, content_type="application/pdf"), None


def load_jd_attachment(job: JobDescription) -> tuple[OutboundAttachment | None, str | None]:
    if not job.jd_description:
        return None, "MISSING_JD"
    try:
        with job.jd_description.open("rb") as handle:
            content = handle.read()
    except Exception:
        return None, "MISSING_JD"
    if not content or len(content) > MAX_ATTACHMENT_BYTES:
        return None, "ATTACHMENT_TOO_LARGE"
    filename = _safe_filename(job.jd_description.name, f"jd_{job.pk}.pdf")
    return OutboundAttachment(name=filename, content_bytes=content, content_type="application/pdf"), None


def load_attachments_for_recipient(
    *,
    candidate: Candidate,
    job: JobDescription | None,
    attachment_types: list[str],
    batch: BulkEmailBatch | None = None,
) -> tuple[list[OutboundAttachment], str | None]:
    """
    Returns (attachments, skip_reason).
    skip_reason is set when a required attachment type cannot be loaded.
    """
    loaded: list[OutboundAttachment] = []
    normalized = {str(item).strip().lower() for item in attachment_types or []}

    if "resume" in normalized:
        resume, error_code = load_resume_attachment(candidate)
        if error_code:
            return [], error_code
        loaded.append(resume)

    if "jd" in normalized:
        if job is None:
            return [], "MISSING_JD"
        jd, error_code = load_jd_attachment(job)
        if error_code:
            return [], error_code
        loaded.append(jd)

    if batch is not None:
        try:
            custom_attachments = BulkEmailCustomAttachmentService.load_custom_attachments(batch=batch)
        except BulkEmailAttachmentLoadError:
            return [], "ATTACHMENT_UNAVAILABLE"
        if custom_attachments:
            custom_names = {item.name.lower() for item in loaded}
            for item in custom_attachments:
                if item.name.lower() in custom_names:
                    return [], "ATTACHMENT_TOO_LARGE"
                custom_names.add(item.name.lower())
            loaded.extend(custom_attachments)

    total_bytes = sum(len(item.content_bytes) for item in loaded)
    if total_bytes > _merged_total_limit_bytes():
        return [], "ATTACHMENT_TOO_LARGE"

    return loaded, None
