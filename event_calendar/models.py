# from django.conf import settings
# from django.db import models
# from django.db.models import Q

# from core.models import BaseModel
# from leads.models import Lead
# from candidates.models import Candidate



 
# def event_attachment_upload_to(instance, filename):
#     return f"event_calendar/attachments/user_{instance.user_id}/{filename}"   


# class EventCalendar(BaseModel):
#     user = models.ForeignKey(
#         settings.AUTH_USER_MODEL,
#         on_delete=models.CASCADE,
#         related_name="events_created",
#     )

    
#     lead = models.ForeignKey(
#         Lead,
#         on_delete=models.SET_NULL,
#         null=True,
#         blank=True,
#         related_name="calendar_events",
#         related_query_name="calendar_event",
#     )
#     candidate = models.ForeignKey(
#         Candidate,
#         on_delete=models.SET_NULL,
#         null=True,
#         blank=True,
#         related_name="calendar_events",
#         related_query_name="calendar_event",
#     )

#     subject = models.CharField(max_length=255)
#     description = models.TextField(blank=True)


#     to_users = models.ManyToManyField(
#         settings.AUTH_USER_MODEL,
#         related_name="events_to",
#         blank=True,
#     )
#     cc_users = models.ManyToManyField(
#         settings.AUTH_USER_MODEL,
#         related_name="events_cc",
#         blank=True,
#     )



#     attachment = models.FileField(
#         upload_to=event_attachment_upload_to,
#         null=True,
#         blank=True,
#     )

#     additional_info = models.JSONField(null=True, blank=True)

#     class Meta:
#         db_table = "event_calendar"
#         ordering = ["-created_at"]
#         constraints = [
        
#             models.CheckConstraint(
#                 condition=~(Q(lead__isnull=False) & Q(candidate__isnull=False)),
#                 name="ck_eventcalendar_not_both_targets",
#             )
#         ]




#     def __str__(self):
#         return self.subject
