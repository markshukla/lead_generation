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
    Future-proof template for all system permissions.
    Naming standard: 'app_label.action_object'
    After adding new permissions, run:
        python manage.py populate_permissions
    """

    # --- DASHBOARD & ANALYTICS ---
    DASHBOARD_VIEW = "dashboard.view", _("View Dashboard Analytics")
    REPORT_EXPORT  = "report.export", _("Export System Reports")

    # --- LEAD MANAGEMENT (app: leads) ---
    LEAD_CREATE = "lead.create", _("Create New Leads")
    LEAD_READ   = "lead.read",   _("View Leads")
    LEAD_UPDATE = "lead.update", _("Update Lead Details")
    LEAD_DELETE = "lead.delete", _("Delete Leads")
    LEAD_ASSIGN = "lead.assign", _("Assign Leads to Team Members")

    # --- JOB MANAGEMENT (app: jobs) ---
    JOB_CREATE  = "job.create",  _("Create Job Postings")
    JOB_PUBLISH = "job.publish", _("Publish/Unpublish Jobs")
    JOB_ARCHIVE = "job.archive", _("Archive Old Jobs")

    # --- CANDIDATE MANAGEMENT (app: candidates) ---
    CANDIDATE_VIEW      = "candidate.view",      _("View Candidate Profiles")
    CANDIDATE_SCHEDULE  = "candidate.schedule",  _("Schedule Interviews")
    CANDIDATE_HIRE      = "candidate.hire",      _("Mark Candidate as Hired")
    CANDIDATE_REJECT    = "candidate.reject",    _("Reject Candidate")

    # --- BENCHPOOL / BDM SOURCING ---
    BENCHPOOL_ACCESS    = "benchpool.access",    _("Access Benchpool / BDM Sourcing")

    # --- COMMUNICATION MANAGEMENT (app: omnichannel) ---
    COMM_EMAIL_SEND    = "omnichannel.send_email",    _("Send Emails to Candidates")
    COMM_WHATSAPP_SEND = "omnichannel.send_whatsapp", _("Send WhatsApp Messages")
    COMM_VIEW_LOGS     = "omnichannel.view_logs",     _("View Communication Logs")

    # --- COMPANY & TEAM MANAGEMENT (app: companies) ---
    MEMBER_INVITE = "company.invite",      _("Invite New Team Members")
    MEMBER_REMOVE = "company.remove",      _("Remove/Ban Team Members")
    ROLE_MANAGE   = "company.role_manage", _("Create/Edit Company Roles")

    # --- BILLING & SETTINGS ---
    BILLING_VIEW  = "billing.view",  _("View Invoices & Plans")
    SETTINGS_EDIT = "settings.edit", _("Edit Company Settings")

    # --- INVOICES / BILLING FUTURE FEATURE (app: invoices) ---
    INVOICE_READ   = "invoice.read",   _("View Company Invoices")
    INVOICE_CREATE = "invoice.create", _("Create New Invoices")

    # --- TASKS FUTURE FEATURE (app: tasks) ---
    TASK_CREATE = "tasks.create", _("Create New Tasks")
    TASK_READ   = "tasks.read",   _("View Tasks")
    TASK_UPDATE = "tasks.update", _("Update Tasks")
    TASK_DELETE = "tasks.delete", _("Delete Tasks")
    TASK_ASSIGN = "tasks.assign", _("Assign Tasks to Users")

    # --- EVENTS / CALENDAR FUTURE FEATURE (app: event_calendar) ---
    EVENT_CREATE = "event.create", _("Create Events")
    EVENT_READ   = "event.read",   _("View Events")
    EVENT_UPDATE = "event.update", _("Update Events")
    EVENT_DELETE = "event.delete", _("Delete Events")

    # --- NOTIFICATIONS FUTURE FEATURE (app: notifications) ---
    NOTIF_SEND   = "notifications.send", _("Send Notifications")
    NOTIF_VIEW   = "notifications.view", _("View Notification Logs")

    # --- NOTES FUTURE FEATURE (app: notes) ---
    NOTE_CREATE = "notes.create", _("Create Notes")
    NOTE_READ   = "notes.read",   _("View Notes")
    NOTE_UPDATE = "notes.update", _("Update Notes")
    NOTE_DELETE = "notes.delete", _("Delete Notes")