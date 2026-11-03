from django.core.management.base import BaseCommand

from apps.companies.choices import PermissionCodename
from apps.companies.models import Permission, Role

_NOTE_PERMISSIONS = (
    PermissionCodename.NOTE_CREATE,
    PermissionCodename.NOTE_READ,
    PermissionCodename.NOTE_UPDATE,
    PermissionCodename.NOTE_DELETE,
)

DEFAULT_ROLE_PERMISSION_CODES = {
    "Admin": (
        PermissionCodename.CANDIDATE_CREATE,
        PermissionCodename.CANDIDATE_READ,
        PermissionCodename.CANDIDATE_UPDATE,
        PermissionCodename.CANDIDATE_DELETE,
        PermissionCodename.LEAD_CREATE,
        PermissionCodename.LEAD_READ,
        PermissionCodename.LEAD_UPDATE,
        PermissionCodename.LEAD_DELETE,
        PermissionCodename.JOB_CREATE,
        PermissionCodename.JOB_READ,
        PermissionCodename.JOB_UPDATE,
        PermissionCodename.JOB_DELETE,
        *_NOTE_PERMISSIONS,
        PermissionCodename.COMPANY_MEMBER_READ,
        PermissionCodename.MEMBER_INVITE,
        PermissionCodename.MEMBER_REMOVE,
        PermissionCodename.ROLE_MANAGE,
    ),
    "Recruiter": (
        PermissionCodename.CANDIDATE_CREATE,
        PermissionCodename.CANDIDATE_READ,
        PermissionCodename.CANDIDATE_UPDATE,
        PermissionCodename.LEAD_CREATE,
        PermissionCodename.LEAD_READ,
        PermissionCodename.LEAD_UPDATE,
        PermissionCodename.JOB_CREATE,
        PermissionCodename.JOB_READ,
        PermissionCodename.JOB_UPDATE,
        PermissionCodename.COMPANY_MEMBER_READ,
        *_NOTE_PERMISSIONS,
        PermissionCodename.BENCHPOOL_READ,
        PermissionCodename.INTERVIEW_READ,
        PermissionCodename.EVENT_READ,
        PermissionCodename.WHATSAPP_READ,
        PermissionCodename.EMAIL_READ,
        PermissionCodename.REPORT_EXPORT,
        PermissionCodename.SETTINGS_EDIT,
    ),
    "BDM": (
        PermissionCodename.CANDIDATE_CREATE,
        PermissionCodename.CANDIDATE_READ,
        PermissionCodename.CANDIDATE_UPDATE,
        PermissionCodename.LEAD_CREATE,
        PermissionCodename.LEAD_READ,
        PermissionCodename.LEAD_UPDATE,
        PermissionCodename.JOB_CREATE,
        PermissionCodename.JOB_READ,
        PermissionCodename.JOB_UPDATE,
        PermissionCodename.COMPANY_MEMBER_READ,
        *_NOTE_PERMISSIONS,
        PermissionCodename.BENCHPOOL_READ,
        PermissionCodename.INTERVIEW_READ,
        PermissionCodename.EVENT_READ,
        PermissionCodename.WHATSAPP_READ,
        PermissionCodename.EMAIL_READ,
        PermissionCodename.REPORT_EXPORT,
        PermissionCodename.SETTINGS_EDIT,
    ),
    "External Client": (
        PermissionCodename.LEAD_READ,
        PermissionCodename.JOB_READ,
        PermissionCodename.CANDIDATE_READ,
        PermissionCodename.INTERVIEW_READ,
        PermissionCodename.KPRO_PAGE_READ,
    ),
}


class Command(BaseCommand):
    help = "Populate the database with default system permissions."

    def handle(self, *args, **kwargs):
        self.stdout.write("Populating system permissions...")

        created_count = 0
        for code, name in PermissionCodename.choices:
            perm, created = Permission.objects.get_or_create(
                code=code,
                defaults={
                    "name": name,
                    "description": f"Enables the '{name}' capability in the system.",
                },
            )
            if created:
                created_count += 1
                self.stdout.write(self.style.SUCCESS(f"Created: {code} -> {name}"))
            elif perm.name != name:
                # Keep labels in sync without deleting or recreating custom permissions.
                perm.name = name
                perm.save(update_fields=["name"])

        permissions_by_code = {
            perm.code: perm
            for perm in Permission.objects.filter(
                code__in={
                    code for codes in DEFAULT_ROLE_PERMISSION_CODES.values() for code in codes
                }
            )
        }

        role_created_count = 0
        role_updated_count = 0
        for role_name, permission_codes in DEFAULT_ROLE_PERMISSION_CODES.items():
            _, created = Role.objects.get_or_create(
                name=role_name,
                company=None,
                defaults={
                    "description": f"Default {role_name} role template.",
                    "is_editable": True,
                    "is_active": True,
                },
            )
            if created:
                role_created_count += 1

            for role in Role.objects.filter(name=role_name, is_active=True):
                existing_codes = set(role.permissions.values_list("code", flat=True))
                missing_codes = [code for code in permission_codes if code not in existing_codes]
                if not missing_codes:
                    continue
                role.permissions.add(*(permissions_by_code[code] for code in missing_codes))
                role_updated_count += 1

        self.stdout.write(
            self.style.SUCCESS(
                f"Successfully ensured {len(PermissionCodename.choices)} permissions exist. "
                f"({created_count} newly created)"
            )
        )
        self.stdout.write(
            self.style.SUCCESS(
                "Ensured default Admin/Recruiter/BDM/External Client baseline permissions on active roles. "
                f"({role_created_count} template roles created, {role_updated_count} roles updated)"
            )
        )
