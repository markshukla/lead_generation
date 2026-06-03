from django.db import models

class TeamsChannelConfig(models.Model):
    """Microsoft Teams channel configuration for notifications."""

    name      = models.CharField(max_length=100, help_text="e.g. 'Sales Team'")
    chat_id   = models.CharField(max_length=255, help_text="ID from MS Graph script")
    is_active = models.BooleanField(default=True, db_index=True)

    notify_on_new_lead = models.BooleanField(default=True, verbose_name="Notify on New Lead")
    notify_on_email    = models.BooleanField(default=False, verbose_name="Notify on Incoming Email")

    class Meta:
        db_table = "communication_teamschannelconfig"
        verbose_name = "Teams Notification Channel"

    def __str__(self) -> str:
        return f"{self.name} ({'Active' if self.is_active else 'Inactive'})"
