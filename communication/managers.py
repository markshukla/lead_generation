from django.db import models
from core.enums import EmailStatusChoice, CaseChoice

class EmailLogManager(models.Manager):
    """Workflow queries - respects BaseModel soft delete"""
    
    def get_queryset(self):
        """Always filter soft-deleted records (BaseModel compatibility)"""
        return super().get_queryset().filter(is_active=True)
    
    def unreviewed(self):
        """Stage 1: NULL/unreviewed emails"""
        return self.filter(email_status__isnull=True).select_related('lead', 'user')

    def actionable(self):
        """Stage 2: NOT_ACTIONED emails"""
        return self.filter(email_status=EmailStatusChoice.NOT_ACTIONED).select_related('lead', 'user')

    def pending_review(self):
        """PENDING case_status emails"""
        return self.filter(case_status=CaseChoice.PENDING).select_related('lead', 'user')

    def for_lead(self, lead_id):
        return self.filter(lead_id=lead_id)

    def for_user(self, user_id):
        return self.filter(user_id=user_id)








