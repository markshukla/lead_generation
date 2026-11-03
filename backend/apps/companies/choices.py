from django.db import models
from django.utils.translation import gettext_lazy as _


class CompanyStatus(models.TextChoices):
    ACTIVE = "active", _("Active")
    INACTIVE = "inactive", _("Inactive")
    ARCHIVED = "archived", _("Archived")


class CompanyRole(models.TextChoices):
    # High Level
    CEO = "ceo", _("CEO")
    DIRECTOR = "director", _("Director")
    ADMIN = "admin", _("Admin")

    # Management
    MANAGER = "manager", _("Manager")
    TEAM_LEAD = "team_lead", _("Team Lead")
    HR = "hr", _("HR")

    # Operational
    RECRUITER = "recruiter", _("Recruiter")
    FREELANCER = "freelancer", _("Freelancer")


class PermissionCodename(models.TextChoices):
    """
    Supported application permissions.

    Naming standard: `resource.action`.
    After adding new permissions, run:
        python manage.py populate_permissions
    """

    # Dashboard / reports
    DASHBOARD_READ = "dashboard.read", _("View Dashboard Analytics")
    DASHBOARD_VIEW = "dashboard.view", _("View Dashboard Analytics (legacy)")
    REPORT_EXPORT = "report.export", _("Export System Reports")

    # Clients (API resource remains `lead.*`)
    LEAD_CREATE = "lead.create", _("Create Clients")
    LEAD_READ = "lead.read", _("View Clients")
    LEAD_UPDATE = "lead.update", _("Update Clients")
    LEAD_DELETE = "lead.delete", _("Delete Clients")
    LEAD_ASSIGN = "lead.assign", _("Assign Clients")
    LEAD_EXPORT = "lead.export", _("Export Clients")

    # Jobs
    JOB_CREATE = "job.create", _("Create Jobs")
    JOB_READ = "job.read", _("View Jobs")
    JOB_UPDATE = "job.update", _("Update Jobs")
    JOB_DELETE = "job.delete", _("Delete Jobs")
    JOB_PUBLISH = "job.publish", _("Publish Jobs")
    JOB_ARCHIVE = "job.archive", _("Archive Jobs")

    # Candidates
    CANDIDATE_CREATE = "candidate.create", _("Create Candidates")
    CANDIDATE_READ = "candidate.read", _("View Candidates")
    CANDIDATE_VIEW = "candidate.view", _("View Candidates (legacy)")
    CANDIDATE_UPDATE = "candidate.update", _("Update Candidates")
    CANDIDATE_DELETE = "candidate.delete", _("Delete Candidates")
    CANDIDATE_EXPORT = "candidate.export", _("Export Candidates")
    CANDIDATE_BULK_UPLOAD = "candidate.bulk_upload", _("Bulk Upload Candidates")
    CANDIDATE_SCHEDULE = "candidate.schedule", _("Schedule Interviews")
    CANDIDATE_HIRE = "candidate.hire", _("Mark Candidate As Hired")
    CANDIDATE_REJECT = "candidate.reject", _("Reject Candidate")

    # Benchpool
    BENCHPOOL_CREATE = "benchpool.create", _("Create Benchpool Records")
    BENCHPOOL_READ = "benchpool.read", _("View Benchpool Records")
    BENCHPOOL_UPDATE = "benchpool.update", _("Update Benchpool Records")
    BENCHPOOL_DELETE = "benchpool.delete", _("Delete Benchpool Records")
    BENCHPOOL_EXPORT = "benchpool.export", _("Export Benchpool Records")

    # Interviews
    INTERVIEW_CREATE = "interview.create", _("Create Interview Records")
    INTERVIEW_READ = "interview.read", _("View Interview Records")
    INTERVIEW_UPDATE = "interview.update", _("Update Interview Records")
    INTERVIEW_DELETE = "interview.delete", _("Delete Interview Records")

    # Notes
    NOTE_CREATE = "notes.create", _("Create Notes")
    NOTE_READ = "notes.read", _("View Notes")
    NOTE_UPDATE = "notes.update", _("Update Notes")
    NOTE_DELETE = "notes.delete", _("Delete Notes")

    # Calendar / events
    EVENT_CREATE = "event.create", _("Create Events")
    EVENT_READ = "event.read", _("View Events")
    EVENT_UPDATE = "event.update", _("Update Events")
    EVENT_DELETE = "event.delete", _("Delete Events")

    # Email / communication
    EMAIL_READ = "email.read", _("View Email Records")
    EMAIL_SEND = "email.send", _("Send Email")
    EMAIL_BULK_SEND = "email.bulk_send", _("Send Bulk Email")
    EMAIL_ATTACHMENT_UPLOAD = "email.attachment_upload", _("Upload Email Attachments")
    COMM_EMAIL_SEND = "omnichannel.send_email", _("Send Emails To Candidates")
    COMM_WHATSAPP_SEND = "omnichannel.send_whatsapp", _("Send WhatsApp Messages")
    COMM_VIEW_LOGS = "omnichannel.view_logs", _("View Communication Logs")

    # WhatsApp
    WHATSAPP_READ = "whatsapp.read", _("View WhatsApp Data")
    WHATSAPP_CREATE = "whatsapp.create", _("Create WhatsApp Data")
    WHATSAPP_UPDATE = "whatsapp.update", _("Update WhatsApp Data")
    WHATSAPP_DELETE = "whatsapp.delete", _("Delete WhatsApp Data")
    WHATSAPP_SEND = "whatsapp.send", _("Send WhatsApp Messages")

    # Notifications
    NOTIFICATIONS_READ = "notifications.read", _("View Notifications")
    NOTIFICATIONS_VIEW = "notifications.view", _("View Notifications (legacy)")
    NOTIFICATIONS_UPDATE = "notifications.update", _("Update Notifications")
    NOTIFICATIONS_SEND = "notifications.send", _("Send Notifications")

    # Company / membership / roles
    COMPANY_MEMBER_READ = "company_member.read", _("View Company Members")
    MEMBER_INVITE = "company.invite", _("Invite Team Members")
    MEMBER_REMOVE = "company.remove", _("Remove Team Members")
    ROLE_MANAGE = "company.role_manage", _("Create Or Edit Company Roles")

    # Company-specific pages / settings
    KPRO_PAGE_READ = "kpro_page.read", _("View KPRO Page")
    SETTINGS_EDIT = "settings.edit", _("Edit Company Settings")

    # Billing / future feature compatibility
    BILLING_READ = "billing.read", _("View Billing")
    BILLING_VIEW = "billing.view", _("View Billing (legacy)")
    INVOICE_READ = "invoice.read", _("View Company Invoices")
    INVOICE_CREATE = "invoice.create", _("Create Invoices")

    # Future tasks compatibility
    TASK_CREATE = "tasks.create", _("Create Tasks")
    TASK_READ = "tasks.read", _("View Tasks")
    TASK_UPDATE = "tasks.update", _("Update Tasks")
    TASK_DELETE = "tasks.delete", _("Delete Tasks")
    TASK_ASSIGN = "tasks.assign", _("Assign Tasks")


PERMISSION_CODE_COMPATIBILITY: dict[str, tuple[str, ...]] = {
    PermissionCodename.DASHBOARD_READ: (PermissionCodename.DASHBOARD_VIEW,),
    PermissionCodename.CANDIDATE_READ: (PermissionCodename.CANDIDATE_VIEW,),
    PermissionCodename.NOTIFICATIONS_READ: (PermissionCodename.NOTIFICATIONS_VIEW,),
    PermissionCodename.BILLING_READ: (PermissionCodename.BILLING_VIEW,),
}


def equivalent_permission_codes(permission_code: str | None) -> tuple[str, ...]:
    """
    Return the requested permission code plus any backward-compatible aliases.

    Compatibility is symmetric so legacy `.view` permissions continue to work
    while new enforcement can standardize on `.read`.
    """
    if not permission_code:
        return tuple()

    normalized = str(permission_code).strip()
    if not normalized:
        return tuple()

    matches = {normalized}
    matches.update(str(code) for code in PERMISSION_CODE_COMPATIBILITY.get(normalized, ()))

    for canonical, legacy_codes in PERMISSION_CODE_COMPATIBILITY.items():
        if normalized in legacy_codes:
            matches.add(str(canonical))
            matches.update(str(code) for code in legacy_codes)

    return tuple(sorted(matches))