from __future__ import annotations

from django.db.models import Q

from master.models import Location

# Match quality rank (lower is better)
_MATCH_EXACT = 1
_MATCH_ALIAS = 2
_MATCH_PREFIX = 3
_MATCH_PARTIAL = 4


def _compute_match_score(location: Location, q_lower: str) -> int | None:
    label = location.display_label.lower()
    city = location.city.lower()
    state = location.state.lower()
    aliases = [alias.lower() for alias in location.aliases]

    if label == q_lower or q_lower in aliases:
        return _MATCH_EXACT

    if any(
        alias == q_lower or alias.startswith(q_lower) or q_lower.startswith(alias)
        for alias in aliases
    ):
        return _MATCH_ALIAS

    if label.startswith(q_lower) or city.startswith(q_lower) or state.startswith(q_lower):
        return _MATCH_PREFIX

    if (
        q_lower in label
        or q_lower in city
        or q_lower in state
        or any(q_lower in alias for alias in aliases)
    ):
        return _MATCH_PARTIAL

    return None


def _candidate_locations(query: str, q_lower: str) -> dict[int, Location]:
    """
    Narrow DB reads to likely matches, then include alias-only hits when needed.
    """
    text_matches = Location.objects.filter(is_active=True).filter(
        Q(display_label__icontains=query)
        | Q(city__icontains=query)
        | Q(state__icontains=query)
    )
    candidates: dict[int, Location] = {loc.pk: loc for loc in text_matches}

    if len(candidates) < 50:
        alias_rows = Location.objects.filter(is_active=True).exclude(aliases=[])
        for location in alias_rows:
            if location.pk in candidates:
                continue
            if _compute_match_score(location, q_lower) is not None:
                candidates[location.pk] = location

    return candidates


def search_locations(q: str, *, limit: int = 10) -> list[Location]:
    """
    Ranked location search for autocomplete suggestions.
    Uses indexed text-field filters first; alias matching stays data-driven.
    """
    query = (q or "").strip()
    if len(query) < 2:
        return []

    q_lower = query.lower()
    cap = max(1, min(limit, 20))
    candidates = _candidate_locations(query, q_lower)

    ranked: list[tuple[int, int, str, Location]] = []
    for location in candidates.values():
        score = _compute_match_score(location, q_lower)
        if score is not None:
            ranked.append((score, location.tier, location.display_label.lower(), location))

    ranked.sort(key=lambda item: (item[0], item[1], item[2]))
    return [location for _, _, _, location in ranked[:cap]]
