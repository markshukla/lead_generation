from django.db import models
from core.enums import LeadStatusChoice
from authentication.models import User

class Lead(models.Model):

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="leads")
    company_name = models.CharField(max_length=255)
    #job_title = models.CharField(max_length=100)
    industry = models.CharField(max_length=100)

    #gstin no,pan card,registration_day,aadhar_card,tin_number


    phone = models.CharField(max_length=15)
    email = models.EmailField()

    first_name = models.CharField(max_length=50)
    last_name = models.CharField(max_length=50)
    role = models.CharField(max_length=100)

    address = models.TextField(blank=True, null=True)
    city = models.CharField(max_length=50)
    country = models.CharField(max_length=50)

    lead_source = models.CharField(max_length=100)
    status = models.CharField(
        max_length=20,
        choices=LeadStatusChoice.choices,
        
    )

    referred_through = models.CharField(max_length=100, blank=True, null=True)
    timezone = models.CharField(max_length=50)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "leads"

    def __str__(self):
        return f"{self.company_name} ({self.first_name})"
