"""
Backend-authoritative config and preview helpers for Bulk Email V1.
"""

from __future__ import annotations

from dataclasses import dataclass

from apps.authentication.models import User
from apps.candidates.models import Candidate
from apps.email_sync.constants import (
    BULK_EMAIL_ATTACHMENT_MAX_BYTES,
    BULK_EMAIL_SUPPORTED_ATTACHMENT_TYPES,
    BULK_EMAIL_TOTAL_ATTACHMENT_MAX_BYTES,
)
from apps.email_sync.services.bulk_email_html_service import sanitize_email_html
from apps.email_sync.services.bulk_email_security_service import sanitize_email_subject
from apps.email_sync.services.bulk_email_merge_service import apply_merge_tags, build_merge_context
from apps.jobs.models import JobDescription


@dataclass(frozen=True)
class BulkEmailTemplate:
    id: str
    label: str
    description: str
    subject: str
    body_html: str


DEFAULT_TEMPLATES: tuple[BulkEmailTemplate, ...] = (
    BulkEmailTemplate(
        id="blank",
        label="Blank",
        description="Start from an empty email.",
        subject="",
        body_html="",
    ),
    BulkEmailTemplate(
        id="shortlist",
        label="Shortlist",
        description="Notify shortlisted candidates about next steps.",
        subject="Next steps for {{job_title}} at {{company_name}}",
        body_html=(
            "<p>Hi {{candidate_name}},</p>"
            "<p>Thank you for your interest in the <strong>{{job_title}}</strong> role at "
            "<strong>{{company_name}}</strong>. We were impressed with your profile and would like "
            "to move forward.</p>"
            "<p>Please reply with your availability for a brief discussion this week.</p>"
            "<p>Best regards,<br>{{recruiter_name}}<br>{{recruiter_email}}</p>"
        ),
    ),
    BulkEmailTemplate(
        id="interview",
        label="Interview Invitation",
        description="Invite candidates to schedule an interview.",
        subject="Interview invitation - {{job_title}}",
        body_html=(
            "<p>Hi {{candidate_name}},</p>"
            "<p>Congratulations! We would like to invite you for an interview for the "
            "<strong>{{job_title}}</strong> position.</p>"
            "<p>Proposed slot: {{interview_date}} at {{interview_time}}.<br>"
            "Meeting link: {{meeting_link}}</p>"
            "<p>Best regards,<br>{{recruiter_name}}<br>{{recruiter_email}}</p>"
        ),
    ),
    BulkEmailTemplate(
        id="follow-up",
        label="Follow-up",
        description="Follow up with candidates who have not responded.",
        subject="Following up - {{job_title}} at {{company_name}}",
        body_html=(
            "<p>Hi {{candidate_name}},</p>"
            "<p>I wanted to follow up regarding the {{job_title}} opportunity at {{company_name}}. "
            "Please let us know if you are still interested.</p>"
            "<p>Best regards,<br>{{recruiter_name}}<br>{{recruiter_email}}</p>"
        ),
    ),
    BulkEmailTemplate(
        id="offer",
        label="Offer Letter",
        description="Share offer details with selected candidates.",
        subject="Offer for {{job_title}} - {{company_name}}",
        body_html=(
            "<p>Hi {{candidate_name}},</p>"
            "<p>We are pleased to extend an offer for the {{job_title}} role at {{company_name}}.</p>"
            "<p>Expected joining: {{joining_date}}<br>Offer amount: {{offer_amount}}</p>"
            "<p>Best regards,<br>{{recruiter_name}}<br>{{recruiter_email}}</p>"
        ),
    ),
    BulkEmailTemplate(
        id="rejected",
        label="Rejected",
        description="Notify candidates that their application was not selected for the position.",
        subject="Update on your application - {{job_title}} at {{company_name}}",
        body_html=(
            "<p>Hi {{candidate_name}},</p>"
            "<p>Thank you for your interest in the <strong>{{job_title}}</strong> position at "
            "<strong>{{company_name}}</strong> and for taking the time to participate in our recruitment process.</p>"
            "<p>After careful consideration, we have decided not to move forward with your application "
            "for this position. We received a strong pool of candidates, and our decision was based on "
            "the requirements of the role and the overall fit for our current needs.</p>"
            "<p>We truly appreciate the time and effort you invested in the process. We encourage you to "
            "keep an eye on future opportunities with <strong>{{company_name}}</strong> that may be a better "
            "match for your skills and experience.</p>"
            "<p>We wish you every success in your job search and future career.</p>"
            "<p>Best regards,<br>{{recruiter_name}}<br>{{recruiter_email}}</p>"
        ),
    ),
)


def get_bulk_email_template_payload() -> list[dict[str, str]]:
    return [
        {
            "id": template.id,
            "label": template.label,
            "description": template.description,
            "subject": template.subject,
            "body_html": template.body_html,
        }
        for template in DEFAULT_TEMPLATES
    ]


def get_bulk_email_attachment_options() -> list[dict[str, int | str]]:
    sizes = {
        "resume": BULK_EMAIL_ATTACHMENT_MAX_BYTES,
        "jd": BULK_EMAIL_TOTAL_ATTACHMENT_MAX_BYTES,
    }
    labels = {
        "resume": "Candidate Resume",
        "jd": "Job Description",
    }
    return [
        {
            "id": key,
            "label": labels.get(key, key.upper()),
            "size_bytes": sizes.get(key, BULK_EMAIL_ATTACHMENT_MAX_BYTES),
        }
        for key in BULK_EMAIL_SUPPORTED_ATTACHMENT_TYPES
    ]


def render_bulk_email_preview(
    *,
    subject: str,
    body_html: str,
    candidate: Candidate,
    job: JobDescription | None,
    coordinator: User | None,
) -> dict[str, str]:
    sanitized_body = sanitize_email_html(body_html)
    context = build_merge_context(candidate=candidate, job=job, coordinator=coordinator)
    return {
        "subject": sanitize_email_subject(apply_merge_tags(subject or "", context)),
        "body_html": apply_merge_tags(sanitized_body, context, escape_values=True),
    }
