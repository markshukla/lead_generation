from django.db import models


class InterviewRound(models.TextChoices):
    RECRUITER = "Recruiter", "Recruiter"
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
    INTERVIEW_L1 = "interview_l1", "Interview L1"
    INTERVIEW_L2 = "interview_l2", "Interview L2"
    OFFER = "offer", "Offer"
    HIRED = "hired", "Hired"
    REJECTED = "rejected", "Rejected"
    WITHDRAWN = "withdrawn", "Withdrawn"
    ON_HOLD = "on_hold", "On Hold"
