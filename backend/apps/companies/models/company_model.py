"""
Company Model
=============
Core tenant entity. Each company is an isolated organisational unit.
"""

from django.db import models
from django.db.models import Q
from django.utils.translation import gettext_lazy as _

from core.models import BaseModel
from apps.companies.choices import CompanyStatus


class Company(BaseModel):
    name = models.CharField(
        max_length=255,
        db_index=True,
        help_text=_("Official legal name of the company."),
    )
    domain = models.CharField(
        max_length=255,
        null=True,
        blank=True,
        db_index=True,
        help_text=_("Primary domain used for tenant resolution."),
    )
    status = models.CharField(
        max_length=20,
        choices=CompanyStatus.choices,
        default=CompanyStatus.ACTIVE,
        db_index=True,
    )
    created_by = models.ForeignKey(
        "authentication.User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_companies",
        help_text=_("The user who created this company record."),
    )

    class Meta:
        db_table        = "companies"
        verbose_name    = _("Company")
        verbose_name_plural = _("Companies")
        ordering        = ["name"]
        indexes = [
            models.Index(fields=["status", "-created_at"]),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["name"],
                condition=Q(is_active=True),
                name="unique_active_company_name",
            ),
            models.UniqueConstraint(
                fields=["domain"],
                condition=Q(is_active=True),
                name="unique_active_company_domain",
            ),
        ]

    def __str__(self) -> str:
        return self.name
