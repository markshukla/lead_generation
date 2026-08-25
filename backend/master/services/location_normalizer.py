from __future__ import annotations

from master.models import Location


def _trim_location(value: str | None) -> str | None:
    if value is None:
        return None
    trimmed = " ".join(str(value).strip().split())
    return trimmed or None


def _find_exact_match(trimmed: str) -> str | None:
    """
    Deterministic canonical lookup only — exact display_label or alias match.
    No fuzzy/partial guessing.
    """
    q_lower = trimmed.lower()

    label_match = (
        Location.objects.filter(is_active=True, display_label__iexact=trimmed)
        .values_list("display_label", flat=True)
        .first()
    )
    if label_match:
        return label_match

    for location in Location.objects.filter(is_active=True).exclude(aliases=[]).only(
        "display_label",
        "aliases",
    ):
        if any(alias.lower() == q_lower for alias in location.aliases):
            return location.display_label

    return None


def normalize_location(value: str | None) -> str | None:
    """
    Soft normalization: exact display_label or alias match returns canonical label;
    otherwise return trimmed free text unchanged.
    """
    trimmed = _trim_location(value)
    if trimmed is None:
        return None

    canonical = _find_exact_match(trimmed)
    return canonical if canonical is not None else trimmed


def coerce_location_field(value: str | None) -> str | None:
    """Shared entry point for write serializers."""
    return normalize_location(value)
