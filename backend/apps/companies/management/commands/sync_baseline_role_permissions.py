from __future__ import annotations

from django.core.management.base import BaseCommand, CommandError

from apps.companies.management.commands.populate_permissions import DEFAULT_ROLE_PERMISSION_CODES
from apps.companies.models import Company, Permission, Role

FEATURE_IMPACT_WARNING = (
    "WARNING: Removing permissions outside the approved baseline may disable access to "
    "Notes, Calendar/Tasks, Notifications, Email/WhatsApp, exports, and other modules "
    "until those permissions are explicitly re-assigned in Django Admin."
)


class Command(BaseCommand):
    help = (
        "Align selected company roles to the approved Admin/Recruiter/BDM baseline. "
        "Dry-run by default; pass --apply to write changes."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--company-id",
            type=int,
            required=True,
            help="Company primary key whose roles will be synchronized.",
        )
        parser.add_argument(
            "--roles",
            type=str,
            default="Admin,Recruiter,BDM",
            help="Comma-separated role names to sync (must exist on the company).",
        )
        parser.add_argument(
            "--apply",
            action="store_true",
            help="Persist permission changes. Without this flag, no database writes occur.",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Explicit dry-run (default when --apply is omitted).",
        )

    def handle(self, *args, **options):
        company_id = options["company_id"]
        apply_changes = options["apply"]

        if apply_changes and options["dry_run"]:
            self.stdout.write(
                self.style.WARNING("--dry-run ignored because --apply was also provided.")
            )

        role_names = self._parse_role_names(options["roles"])
        company = self._get_company(company_id)
        self.stdout.write(f"Company: {company.name} (id={company.pk})")
        self.stdout.write(
            self.style.WARNING(FEATURE_IMPACT_WARNING)
            if not apply_changes
            else self.style.NOTICE(FEATURE_IMPACT_WARNING)
        )

        any_removals = False
        planned_updates: list[tuple[Role, set[str], set[str], set[str]]] = []

        for role_name in role_names:
            baseline_codes = self._baseline_codes_for_role(role_name)
            role = self._get_company_role(company, role_name)
            current_codes = set(role.permissions.values_list("code", flat=True))
            to_add = sorted(baseline_codes - current_codes)
            to_remove = sorted(current_codes - baseline_codes)
            if to_remove:
                any_removals = True
            planned_updates.append((role, baseline_codes, set(to_add), set(to_remove)))
            self._print_role_plan(role, current_codes, to_add, to_remove, len(baseline_codes))

        if not apply_changes:
            self.stdout.write(
                self.style.SUCCESS(
                    "Dry-run complete. No database changes were made. "
                    "Re-run with --apply to persist the plan above."
                )
            )
            return

        if any_removals:
            self.stdout.write(self.style.WARNING(FEATURE_IMPACT_WARNING))

        permission_map = self._load_required_permissions(
            {code for _, baseline, _, _ in planned_updates for code in baseline}
        )

        updated_count = 0
        for role, baseline_codes, _, _ in planned_updates:
            role.permissions.set([permission_map[code] for code in sorted(baseline_codes)])
            updated_count += 1
            self.stdout.write(
                self.style.SUCCESS(
                    f"Applied baseline to role {role.name!r} (id={role.pk}) "
                    f"— {len(baseline_codes)} permissions."
                )
            )

        self.stdout.write(
            self.style.SUCCESS(
                f"Baseline sync applied to {updated_count} role(s) on company id={company.pk}."
            )
        )

    def _parse_role_names(self, roles_raw: str) -> list[str]:
        role_names = [part.strip() for part in roles_raw.split(",") if part.strip()]
        if not role_names:
            raise CommandError("--roles must include at least one role name.")
        unknown = [name for name in role_names if name not in DEFAULT_ROLE_PERMISSION_CODES]
        if unknown:
            raise CommandError(
                f"Unknown role name(s) for baseline sync: {', '.join(unknown)}. "
                f"Supported: {', '.join(DEFAULT_ROLE_PERMISSION_CODES)}."
            )
        return role_names

    def _get_company(self, company_id: int) -> Company:
        try:
            return Company.objects.get(pk=company_id)
        except Company.DoesNotExist as exc:
            raise CommandError(f"Company id={company_id} does not exist.") from exc

    def _baseline_codes_for_role(self, role_name: str) -> set[str]:
        return {str(code) for code in DEFAULT_ROLE_PERMISSION_CODES[role_name]}

    def _get_company_role(self, company: Company, role_name: str) -> Role:
        try:
            role = Role.objects.get(company=company, name=role_name, is_active=True)
        except Role.DoesNotExist as exc:
            raise CommandError(
                f"Active role {role_name!r} not found for company id={company.pk}."
            ) from exc
        except Role.MultipleObjectsReturned as exc:
            raise CommandError(
                f"Multiple active roles named {role_name!r} exist for company id={company.pk}."
            ) from exc
        return role

    def _print_role_plan(
        self,
        role: Role,
        current_codes: set[str],
        to_add: list[str],
        to_remove: list[str],
        final_count: int,
    ) -> None:
        self.stdout.write("")
        self.stdout.write(
            f"Role: {role.name} (id={role.pk}, company_id={role.company_id})"
        )
        self.stdout.write(f"  Current count: {len(current_codes)}")
        self.stdout.write(f"  Current permissions: {', '.join(sorted(current_codes)) or '(none)'}")
        self.stdout.write(f"  To add ({len(to_add)}): {', '.join(to_add) or '(none)'}")
        self.stdout.write(f"  To remove ({len(to_remove)}): {', '.join(to_remove) or '(none)'}")
        self.stdout.write(f"  Expected final count: {final_count}")

    def _load_required_permissions(self, required_codes: set[str]) -> dict[str, Permission]:
        permissions = Permission.objects.filter(code__in=required_codes)
        found = {perm.code: perm for perm in permissions}
        missing = sorted(required_codes - set(found))
        if missing:
            raise CommandError(
                "Cannot apply baseline: missing Permission records for codes: "
                f"{', '.join(missing)}. Run populate_permissions first."
            )
        return found
