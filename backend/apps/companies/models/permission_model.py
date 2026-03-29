"""
Permission Model
================
System-level capabilities defined via PermissionCodename choices.
"""

from django.db import models
from django.utils.translation import gettext_lazy as _

from core.models import BaseModel
from apps.companies.choices import PermissionCodename


class Permission(BaseModel):
    """
    A single system capability.
    Codenames are restricted to the PermissionCodename choices enum
    (Single Source of Truth).
    """

    name = models.CharField(
        max_length=100,
        help_text=_("Readable name, e.g. 'Create Leads'"),
    )
    code = models.CharField(
        max_length=100,
        unique=True,
        db_index=True,
        choices=PermissionCodename.choices,
        help_text=_("Unique system identifier, e.g. 'lead.create'"),
    )
    description = models.TextField(blank=True)

    class Meta:
        db_table        = "permissions"
        verbose_name    = _("Permission")
        verbose_name_plural = _("Permissions")
        ordering        = ["code"]

    def __str__(self) -> str:
        return f"{self.name} ({self.code})"
