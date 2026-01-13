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
    
    QUALIFIED = "qualified", "Qualified (Meets Requirements)"
    REJECTED = "rejected", "Rejected (Not Suitable)"


class JobTypeChoice(models.TextChoices):
    """
    Employment contract types for job descriptions.
    
    Used in JobDescription model to categorize job requirements from clients.
    """
    FULL_TIME = "full_time", "Full Time Employment"
    PART_TIME = "part_time", "Part Time Employment"
    CONTRACT = "contract", "Contract/Freelance"
    REMOTE = "remote", "Remote Work"
  


class EmailStatusChoice(models.TextChoices):
    """
    3-Stage Email Workflow Status for Recruitment Automation:
    
    1. UNREVIEWED (NULL): Market/client job req → Pending recruiter review
    2. NOT_ACTIONED: Relevant → Lead created → Needs follow-up action
    3. ACTIONED: Done/Ignored → No further action required
    
    Workflow: Market Email → Review → Lead Creation → Action/Close
    """
    UNREVIEWED = 'unreviewed'
    NO_ACTION = 'not relevant'
    ACTION = 'action taken' 


class DirectionChoice(models.TextChoices):
    """
    Email communication direction tracking inbound vs outbound messages.
    
    Used to filter emails by flow: Client→Us (INBOUND) vs Us→Client (OUTBOUND).
    """
    INBOUND = 'inbound', 'Inbound (Received from Client/Market)'
    OUTBOUND = 'outbound', 'Outbound (Sent to Client/Market)'


class CaseChoice(models.TextChoices):
    """
    Email case_status determination for automated lead generation.
    
    Recruiter marks during review process:
    - RELEVANT: Create Lead + NOT_ACTIONED status
    - IRRELEVANT: ACTIONED status (No Lead created)
    - PENDING: Still under review
    """
    RELEVANT = 'relevant', 'OPEN (Create Lead)'
    IRRELEVANT = 'irrelevant', 'IGNORED (Ignore)'
    Inprogress = 'Inprogress', 'Inprogress'
    CLOSE = 'close', 'Close'
    #Converted = 'converted', 'converted'
    



class EmailActionChoice(models.TextChoices):
    """
    Individual recruiter actions tracked in EmailActionLog audit trail.
    
    Provides complete visibility into recruiter activity on each email.
    """
    OPENED = 'opened', 'Email Opened/Viewed'
    REPLIED = 'replied', 'Replied to Email'
    ACTIONED = 'actioned', 'Marked as Actioned/Completed'
    IGNORED = 'ignored', 'Explicitly Ignored'
