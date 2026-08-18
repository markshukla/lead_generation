"""Shared helpers for building deduplicated filter dropdown options."""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable

from core.parsing.utils import clean_text


def normalize_filter_option_key(value: str) -> str:
    """Normalize a filter option for case/whitespace-insensitive deduplication."""
    cleaned = clean_text(value, max_len=512)
    return (cleaned or "").casefold()


def dedupe_filter_options(raw_values: Iterable[str]) -> list[str]:
    """
    Return sorted unique filter labels.

    Values that differ only by case or whitespace collapse to one entry.
    The canonical label is the most frequent raw variant; ties break alphabetically.
    """
    groups: dict[str, Counter[str]] = {}
    for raw in raw_values:
        if raw is None:
            continue
        cleaned = clean_text(str(raw), max_len=512)
        if not cleaned:
            continue
        key = normalize_filter_option_key(cleaned)
        groups.setdefault(key, Counter())[cleaned] += 1

    canonical: list[str] = []
    for key in sorted(groups.keys()):
        variants = groups[key]
        label, _count = sorted(variants.items(), key=lambda item: (-item[1], item[0].casefold()))[0]
        canonical.append(label)
    return sorted(canonical, key=str.casefold)
