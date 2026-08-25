import json
from pathlib import Path

from django.core.management.base import BaseCommand

from master.models import Location


def _normalize_aliases(raw_aliases: list[str] | None) -> list[str]:
    seen: set[str] = set()
    normalized: list[str] = []
    for alias in raw_aliases or []:
        cleaned = " ".join(str(alias).strip().split())
        if not cleaned:
            continue
        key = cleaned.lower()
        if key in seen:
            continue
        seen.add(key)
        normalized.append(cleaned)
    return normalized


class Command(BaseCommand):
    help = (
        "Seed India location master data from india_locations.json. "
        "Idempotent: safe to run multiple times during deployment."
    )

    def handle(self, *args, **options):
        data_path = Path(__file__).resolve().parent.parent.parent / "data" / "india_locations.json"
        with data_path.open(encoding="utf-8") as handle:
            rows = json.load(handle)

        created_count = 0
        updated_count = 0
        unchanged_count = 0

        for row in rows:
            defaults = {
                "city": row["city"],
                "state": row["state"],
                "tier": row.get("tier", 2),
                "aliases": _normalize_aliases(row.get("aliases")),
                "is_active": True,
            }
            location, created = Location.objects.update_or_create(
                display_label=row["display_label"],
                defaults=defaults,
            )
            if created:
                created_count += 1
                continue

            current = {
                "city": location.city,
                "state": location.state,
                "tier": location.tier,
                "aliases": list(location.aliases or []),
                "is_active": location.is_active,
            }
            if current == defaults:
                unchanged_count += 1
            else:
                updated_count += 1

        self.stdout.write(
            self.style.SUCCESS(
                "Seeded location master: "
                f"{len(rows)} rows processed "
                f"({created_count} created, {updated_count} updated, {unchanged_count} unchanged)."
            )
        )
