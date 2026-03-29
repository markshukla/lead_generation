"""
CompanyMember Model
===================
Junction table: User → Company → Role (RBAC link).
"""

from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q
from django.utils.translation import gettext_lazy as _

from core.models import BaseModel


class CompanyMember(BaseModel):
    """
    Links a user to a company with a specific role.
    One user may belong to multiple companies with different roles.
    """

    company = models.ForeignKey(
        "companies.Company",
        on_delete=models.CASCADE,
        related_name="members",
        help_text=_("The company this membership applies to."),
    )
    user = models.ForeignKey(
        "authentication.User",
        on_delete=models.CASCADE,
        related_name="memberships",
        help_text=_("The user being granted access."),
    )
    role = models.ForeignKey(
        "companies.Role",
        on_delete=models.PROTECT,
        related_name="members",
        help_text=_("The role assigned to this user in this company."),
    )

    is_active = models.BooleanField(default=True, db_index=True, help_text=_("Revoke to temporarily disable access without deleting the pairing."))

    class Meta:
        db_table        = "company_members"
        verbose_name    = _("Company Member")
        verbose_name_plural = _("Company Members")
        constraints = [
            models.UniqueConstraint(
                fields=["company", "user"],
                condition=Q(is_active=True),
                name="unique_active_company_membership",
            ),
        ]
        indexes = [
            models.Index(fields=["user", "company", "is_active"]),
            models.Index(fields=["company", "role"]),
        ]

    def clean(self):
        super().clean()
        if hasattr(self, 'role_id') and self.role_id and hasattr(self, 'company_id') and self.company_id:
            # The role must either belong to this company (custom role)
            # or belong to no company (system role).
            if self.role.company_id is not None and self.role.company_id != self.company_id:
                raise ValidationError({
                    "role": _("The selected role does not belong to this company. Please choose a system role or a role created for this company.")
                })

    def __str__(self) -> str:
        return f"{self.user} @ {self.company} [{self.role.name}]"
