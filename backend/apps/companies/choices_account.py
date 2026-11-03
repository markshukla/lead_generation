from django.db import models
from django.utils.translation import gettext_lazy as _


class UserAccountKind(models.TextChoices):
    INTERNAL = "internal", _("Internal employee")
    EXTERNAL_CLIENT = "external_client", _("External client user")
