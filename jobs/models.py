from django.db import models
from leads.models import Lead
from core import enums
from core.models import BaseModel  

class JobDescription(BaseModel):  
    lead = models.ForeignKey(Lead, on_delete=models.CASCADE, related_name="jobs")
    client_job_id = models.IntegerField(null=True,blank=True)
    client_job_designation = models.CharField(null=True,blank=True,max_length=100)
    market_job_designation = models.CharField(null=True,blank=True,max_length=100)
    salary_min = models.PositiveIntegerField(null=True,blank=True)
    salary_max = models.PositiveIntegerField(null=True,blank=True)
    salary_currency = models.CharField(max_length=10,null=True,blank=True)
    experience_min = models.PositiveIntegerField(null=True,blank=True)
    experience_max = models.PositiveIntegerField(null=True,blank=True)
    job_location = models.CharField(max_length=100,null=True,blank=True)
    job_type = models.CharField(
        max_length=20, choices=enums.JobTypeChoice.choices,
        default=enums.JobTypeChoice.FULL_TIME,
    )
    
    jd_description = models.FileField(
    upload_to="jd_descriptions/",
    null=True,
    blank=True
)



    class Meta:
        unique_together = ('lead', 'client_job_id')
        db_table = "job_descriptions"

    def __str__(self):
        return self.client_job_designation or self.market_job_designation or "Job"