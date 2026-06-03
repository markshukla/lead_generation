"""
Role Model
==========
Container for a set of Permissions.
  - System Roles: company=None (available globally, e.g. 'Trial User')
  - Custom Roles: company=Set  (created per company)
"""

from django.db import models
from django.db.models import Q
from django.utils.translation import gettext_lazy as _

from core.models import BaseModel


class Role(BaseModel):
    name = models.CharField(
        max_length=100, 
        db_index=True, 
        help_text=_("Enter the name of the role (e.g. 'Sales Manager', 'Recruiter', 'Super Admin').")
    )
    description = models.TextField(
        blank=True,
        help_text=_("Optional brief description of what this role does.")
    )

    company = models.ForeignKey(
        "companies.Company",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="roles",
        help_text=_("Select a Company to make this a custom role for that specific company. LEAVE BLANK for System-Global roles (like a platform Admin)."),
    )

    permissions = models.ManyToManyField(
        "companies.Permission",
        related_name="roles",
        blank=True,
        help_text=_("Hold Command/Ctrl to select multiple. These represent the exact capabilities granted to users with this role."),
    )

    is_editable = models.BooleanField(
        default=True,
        help_text=_("If False this role cannot be modified (e.g. the built-in 'Admin' role)."),
    )

    class Meta:
        db_table        = "company_roles"
        verbose_name    = _("Role")
        verbose_name_plural = _("Roles")
        indexes = [
            models.Index(fields=["company", "is_active"], name="role_company_active_idx"),
        ]
        constraints = [
            # Custom roles: unique name per company
            models.UniqueConstraint(
                fields=["company", "name"],
                condition=Q(is_active=True) & Q(company__isnull=False),
                name="unique_active_role_per_company",
            ),
            # System roles: unique name globally
            models.UniqueConstraint(
                fields=["name"],
                condition=Q(is_active=True) & Q(company__isnull=True),
                name="unique_active_system_role",
            ),
        ]

    def __str__(self) -> str:
        ctx = self.company.name if self.company_id else "System"
        return f"{self.name} ({ctx})"

    def clone_to_company(self, company) -> "Role":
        """
        Creates a copy of this role for a specific company, preserving the exact same permissions.
        This is typically called on a `company=None` (System Template) role.
        """
        if self.company_id == company.id:
            # Prevent cloning from same company to same company
            return self

        # Determine if we should set `is_editable` to True or keep the template's setting.
        # Generally, when a company clones a system role, they want to be able to edit their
        # local copy unless it's a strictly locked role like "Owner". For now, we keep it same.
        clone, created = Role.objects.get_or_create(
            name=self.name,
            company=company,
            defaults={
                "description": self.description,
                "is_editable": self.is_editable,
                "is_active": True,
            }
        )
        
        # If it's a new clone, copy over all the permissions
        if created:
            clone.permissions.set(self.permissions.all())
            
        return clone
