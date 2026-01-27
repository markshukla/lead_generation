from django.db import models
from authentication.models import User
from core.enums import LeadStatusChoice
from core.models import BaseModel  



class Lead(BaseModel):
    """
    Lead = Contact person (HR / CEO / Founder / Manager / Personal)
    Company info optional (for freelancers/personal contacts)
    """

    owner = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="leads",
        help_text="Recruiter who owns this contact"
    )

    first_name = models.CharField(max_length=50)
    last_name = models.CharField(max_length=50, blank=True)
    role = models.CharField(max_length=100, blank=True, null=True, help_text="HR / CEO / Manager / Freelancer")
    email = models.EmailField(unique=True, help_text="Unique contact email")
    phone = models.CharField(max_length=20, blank=True, null=True)
    company_name = models.CharField(max_length=255, blank=True, null=True)
    company_domain = models.CharField(max_length=255, blank=True, null=True, db_index=True,
                                      help_text="Derived from email domain (google.com)")
    
    industry = models.CharField(max_length=100, blank=True, null=True)
    address = models.TextField(blank=True, null=True)
    city = models.CharField(max_length=50, blank=True, null=True)
    country = models.CharField(max_length=50, blank=True, null=True)
    timezone = models.CharField(max_length=50, blank=True, null=True)
    lead_source = models.CharField(max_length=100, blank=True, null=True,
                                   help_text="Microsoft Graph / Manual / Referral / WhatsApp / Other")
    status = models.CharField(max_length=20, choices=LeadStatusChoice.choices,
                              default=LeadStatusChoice.NEW)
    referred_through = models.CharField(max_length=100, blank=True, null=True)
    notes = models.TextField(max_length=100, blank=True, null=True, help_text="Additional information about the lead")

    class Meta:
        db_table = "leads"
        indexes = [
            models.Index(fields=["company_domain"]),
            models.Index(fields=["company_name"]),
            models.Index(fields=["email"]),
        ]

    def __str__(self):
        if self.company_name:
            return f"{self.first_name} ({self.company_name})"
        return f"{self.first_name} (Personal)"

