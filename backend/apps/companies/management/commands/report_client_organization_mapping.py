"""
Dry-run report: suggest ClientOrganization groupings from existing Lead.company_name.

Does not write to the database unless --apply is passed (apply not implemented in Phase 2).
"""

from __future__ import annotations

from collections import defaultdict

from django.core.management.base import BaseCommand
from django.db import models
from django.utils.text import slugify

from apps.companies.models import ClientOrganization
from apps.leads.models import Lead


def _normalize_slug(name: str) -> str:
    base = slugify((name or "").strip()) or "unknown"
    return base[:120]


class Command(BaseCommand):
    help = "Report how existing leads could map to ClientOrganization records (dry-run by default)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--company-id",
            type=int,
            help="Limit report to leads owned within a tenant company context (optional).",
        )

    def handle(self, *args, **options):
        company_id = options.get("company_id")
        leads = Lead.objects.filter(is_active=True).exclude(company_name__isnull=True).exclude(
            company_name=""
        )
        if company_id:
            # Leads do not FK Company; report is global unless filtered by owner membership later.
            self.stdout.write(self.style.WARNING(f"company-id filter is informational only in Phase 2."))

        grouped: dict[tuple[str, str], list[int]] = defaultdict(list)
        unmapped_no_name: list[int] = list(
            Lead.objects.filter(is_active=True)
            .filter(models.Q(company_name__isnull=True) | models.Q(company_name=""))
            .values_list("pk", flat=True)
        )

        for lead in leads.only("id", "company_name", "client_organization_id"):
            if lead.client_organization_id:
                continue
            slug = _normalize_slug(lead.company_name or "")
            grouped[(lead.company_name.strip(), slug)].append(lead.id)

        self.stdout.write(self.style.SUCCESS("Client organization mapping report (dry-run)"))
        self.stdout.write(f"Leads already linked to ClientOrganization: {Lead.objects.exclude(client_organization_id__isnull=True).count()}")
        self.stdout.write(f"Leads without company_name (cannot map by name): {len(unmapped_no_name)}")
        self.stdout.write(f"Distinct company_name groups (unmapped): {len(grouped)}")

        ambiguous = []
        for (name, slug), lead_ids in sorted(grouped.items(), key=lambda x: x[0][0].lower()):
            existing = ClientOrganization.objects.filter(slug=slug)
            if existing.count() > 1:
                ambiguous.append((name, slug, lead_ids))
            self.stdout.write(
                f"  - {name!r} slug={slug!r} leads={len(lead_ids)} ids_sample={lead_ids[:5]}"
            )

        if ambiguous:
            self.stdout.write(self.style.WARNING(f"Ambiguous slug collisions: {len(ambiguous)}"))
        self.stdout.write(
            self.style.NOTICE("No database changes made. Use a future backfill command with explicit approval.")
        )
