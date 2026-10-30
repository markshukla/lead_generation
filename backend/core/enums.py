from django.db import models


class LoginMethodTypeChoice(models.IntegerChoices):
    """
    Enumeration of login methods for user authentication in recruitment platform.
    
    Used in Session model to track how users logged in.
    """
    REGULAR = 1, "Regular Username/Password"
    GOOGLE = 2, "Google OAuth2"
    FACEBOOK = 3, "Facebook OAuth2" 
    LINKEDIN = 4, "LinkedIn OAuth2"


class UserRoleChoice(models.TextChoices):
    """
    User roles defining permissions and access levels in the recruitment system.
    
    Controls dashboard access, lead ownership, and email management permissions.
    """
    ADMIN = "admin", "Admin (Full System Access)"
    RECRUITER = "recruiter", "Recruiter (Lead & Email Management)"
    SALES = "sales", "Sales (Lead Viewing Only)"


class LeadStatusChoice(models.TextChoices):
    """
    Lead progression stages in recruitment pipeline.
    
    Tracks candidate/job requirement from initial contact through hiring process.
    """
    
    NEW = "new", "New Contact"
    CONTACTED = "contacted", "Contacted"
    ACTIVE = "active", "Active (Sending Jobs)"
    DORMANT = "dormant", "Dormant (No Response)"
    BLOCKED = "blocked", "Blocked / Spam"


class JobTypeChoice(models.TextChoices):
    """
    Employment contract types for job descriptions.
    
    Used in JobDescription model to categorize job requirements from clients.
    """
    FULL_TIME = "full_time", "Full Time Employment"
    PART_TIME = "part_time", "Part Time Employment"
    CONTRACT = "contract", "Contract/Freelance"
    REMOTE = "remote", "Remote Work"


class JobStatusChoice(models.TextChoices):
    """
    Job posting lifecycle status.
    """
    OPEN = "open", "Open"
    CLOSED = "closed", "Closed"
    ON_HOLD = "on_hold", "On Hold"
    DRAFT = "draft", "Draft"
  


class EmailStatusChoice(models.TextChoices):
    """
    Email workflow states for recruitment automation.

    UNREVIEWED   → new email, pending review
    ACTION       → admin trigger: auto-create Client on save
    NOT_ACTIONED → relevant but Client not yet created (needs follow-up)
    CLOSED       → completed or ignored, no further action needed
    """

    UNREVIEWED   = "unreviewed",   "Unreviewed"
    ACTION       = "action",       "Action Required (Create Client)"
    NOT_ACTIONED = "not_actioned", "Not Yet Actioned (Follow-up)"
    CLOSED       = "closed",       "Closed / Ignored"



class DirectionChoice(models.TextChoices):
    """
    Email communication direction tracking inbound vs outbound messages.
    
    Used to filter emails by flow: Client→Us (INBOUND) vs Us→Client (OUTBOUND).
    """
    INBOUND = 'inbound', 'Inbound (Received from Client/Market)'
    OUTBOUND = 'outbound', 'Outbound (Sent to Client/Market)'


class EmailProviderChoice(models.TextChoices):
    """
    Identifies which email provider synchronized this email.
    """
    GENERIC = "generic", "Generic / Default"
    GMAIL = "gmail", "Google Workspace / Gmail"
    OUTLOOK = "outlook", "Microsoft Outlook"



class MsgDeliveryStatus(models.TextChoices):
    """
    Delivery status for OUTBOUND messages (from statuses webhook). [web:548]
    """
    SENT = "sent", ("Sent")
    DELIVERED = "delivered", ("Delivered")
    READ = "read", ("Read")
    FAILED = "failed", ("Failed")