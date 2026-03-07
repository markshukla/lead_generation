from django.core.management.base import BaseCommand
from apps.companies.models import Permission
from apps.companies.choices import PermissionCodename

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
                    "description": f"Enables the '{name}' capability in the system."
                }
            )
            if created:
                created_count += 1
                self.stdout.write(self.style.SUCCESS(f"Created: {code} -> {name}"))
            else:
                
                # Make sure the name is updated if we ever changed it in choices.py
                if perm.name != name:
                    perm.name = name
                    perm.save(update_fields=["name"])
                    
        self.stdout.write(self.style.SUCCESS(f"Successfully ensured {len(PermissionCodename.choices)} permissions exist. ({created_count} newly created)"))
