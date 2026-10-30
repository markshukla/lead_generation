from django.db import models


class RecipientType(models.TextChoices):
    TO = "to", "To"
    CC = "cc", "Cc"


class EventEntityType(models.TextChoices):
    LEAD = "lead", "Client"
    CANDIDATE = "candidate", "Candidate"
