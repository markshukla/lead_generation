"""
Many-to-many link: external users ↔ client organizations.
"""

from django.conf import settings
from django.db import models
from django.utils.translation import gettext_lazy as _

from core.models import BaseModel


class ClientUserAssignment(BaseModel):
    """Explicit assignment of an external client user to a client organization."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="client_assignments",
        help_text=_("External client user (account_kind=external_client)."),
    )
    client_organization = models.ForeignKey(
        "companies.ClientOrganization",
        on_delete=models.CASCADE,
        related_name="user_assignments",
        help_text=_("Client organization this user may access."),
    )
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        db_table = "client_user_assignments"
        verbose_name = _("Client user assignment")
        verbose_name_plural = _("Client user assignments")
        constraints = [
            models.UniqueConstraint(
                fields=["user", "client_organization"],
                name="uniq_user_client_organization",
            ),
        ]
        indexes = [
            models.Index(fields=["user", "is_active"]),
            models.Index(fields=["client_organization", "is_active"]),
        ]

    def clean(self):
        from django.core.exceptions import ValidationError

        from apps.companies.choices_account import UserAccountKind

        super().clean()
        if self.user_id and getattr(self.user, "account_kind", None) != UserAccountKind.EXTERNAL_CLIENT:
            raise ValidationError(
                {"user": "Only external client users can be assigned to client organizations."}
            )
        if (
            self.client_organization_id
            and self.user_id
            and self.client_organization.company_id
        ):
            # Future: enforce user.tenant if added; for now assignments are global per CRM tenant.
            pass

    def save(self, *args, **kwargs):
        self.full_clean()
        return super().save(*args, **kwargs)

    def __str__(self) -> str:
        status = "active" if self.is_active else "inactive"
        return f"{self.user_id} → {self.client_organization_id} ({status})"
