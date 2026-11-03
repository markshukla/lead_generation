"""
Canonical hiring-client identity for external client data isolation.
"""

from django.db import models
from django.utils.translation import gettext_lazy as _

from core.models import BaseModel


class ClientOrganization(BaseModel):
    """
    A hiring client organization within an application tenant (Company).

    Leads and jobs link here for client-level authorization — not via raw company_name.
    """

    company = models.ForeignKey(
        "companies.Company",
        on_delete=models.CASCADE,
        related_name="client_organizations",
        help_text=_("Application tenant that owns this client record."),
    )
    name = models.CharField(max_length=255, help_text=_("Display name of the hiring client."))
    slug = models.SlugField(
        max_length=120,
        help_text=_("Normalized unique key per tenant (used in admin and reporting)."),
    )
    domain_hint = models.CharField(
        max_length=255,
        blank=True,
        default="",
        help_text=_("Optional metadata only — not used for authorization."),
    )
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        db_table = "client_organizations"
        verbose_name = _("Client organization")
        verbose_name_plural = _("Client organizations")
        constraints = [
            models.UniqueConstraint(
                fields=["company", "slug"],
                name="uniq_client_org_slug_per_company",
            ),
        ]
        indexes = [
            models.Index(fields=["company", "is_active"]),
            models.Index(fields=["name"]),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.company_id})"
