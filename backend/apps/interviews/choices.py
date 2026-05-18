from django.db import models


class InterviewRound(models.TextChoices):
    HR = "HR", "HR"
    L1 = "L1", "L1"
    L2 = "L2", "L2"
    MANAGER = "Manager", "Manager"
    FINAL = "Final", "Final"


class InterviewStatus(models.TextChoices):
    SCHEDULED = "scheduled", "Scheduled"
    COMPLETED = "completed", "Completed"
    REJECTED = "rejected", "Rejected"
    SELECTED = "selected", "Selected"


class InterviewStage(models.TextChoices):
    MATCHED = "matched", "Matched"
    SHORTLISTED = "shortlisted", "Shortlisted"
    INTERVIEWING = "interviewing", "Interviewing"
    OFFER = "offer", "Offer"
    HIRED = "hired", "Hired"
    REJECTED = "rejected", "Rejected"
    WITHDRAWN = "withdrawn", "Withdrawn"
    ON_HOLD = "on_hold", "On Hold"
