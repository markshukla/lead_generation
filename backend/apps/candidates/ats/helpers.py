"""
Shared ATS helper utilities (normalization, feedback formatting, skill matching).
"""

from __future__ import annotations

import re
from difflib import SequenceMatcher
from functools import lru_cache
from typing import List, Set, Tuple

from apps.candidates.ats.config import SkillMatchingRules, SkillsScoringRules
from apps.candidates.ats.constants import MATCH_RATIO_DECIMALS

_FALLBACK_SPLIT_RE = re.compile(r"[,;/|\n]+")
_FALLBACK_WORD_RE = re.compile(r"[a-zA-Z#+.\d]+")


def normalize_text(text: str) -> str:
    """Generic lower/strip normalizer for non-skill fields (location, notice, etc.)."""
    if not text:
        return ""
    return text.strip().lower()


def feedback_line(points: int, maximum: int) -> str:
    return f"{points}/{maximum}"


def round_ratio(ratio: float) -> float:
    return round(ratio, MATCH_RATIO_DECIMALS)


def normalize_skill_token(text: str, rules: SkillMatchingRules) -> str:
    """Normalized form used for skill comparison (step 2 in match priority)."""
    if not text:
        return ""
    token = text.strip().lower()
    for old, new in rules.normalization.replacements:
        token = token.replace(old, new)
    for ch in rules.normalization.strip_chars:
        token = token.replace(ch, "")
    return token


@lru_cache(maxsize=4)
def _canonical_lookup(rules: SkillMatchingRules) -> dict[str, str]:
    """Map normalized skill variants to a shared canonical token."""
    lookup: dict[str, str] = {}
    for group in rules.synonym_groups:
        normalized = [normalize_skill_token(item, rules) for item in group]
        normalized = [n for n in normalized if n]
        if not normalized:
            continue
        canonical = min(normalized)
        for variant in normalized:
            lookup[variant] = canonical
    return lookup


@lru_cache(maxsize=4)
def _blocked_pair_keys(rules: SkillMatchingRules) -> Set[Tuple[str, str]]:
    keys: Set[Tuple[str, str]] = set()
    for left, right in rules.false_positive_pairs:
        a = normalize_skill_token(left, rules)
        b = normalize_skill_token(right, rules)
        if a and b:
            keys.add(tuple(sorted((a, b))))
    return keys


def _resolve_canonical(token: str, rules: SkillMatchingRules) -> str:
    if not token:
        return ""
    return _canonical_lookup(rules).get(token, token)


def _is_blocked_pair(
    norm_a: str,
    norm_b: str,
    *,
    rules: SkillMatchingRules,
) -> bool:
    if not norm_a or not norm_b:
        return False
    blocked = _blocked_pair_keys(rules)
    pair_key = tuple(sorted((norm_a, norm_b)))
    if pair_key in blocked:
        return True
    canon_a = _resolve_canonical(norm_a, rules)
    canon_b = _resolve_canonical(norm_b, rules)
    return tuple(sorted((canon_a, canon_b))) in blocked


def _fuzzy_similarity(left: str, right: str) -> float:
    return SequenceMatcher(None, left, right).ratio()


def _passes_fuzzy_guards(left: str, right: str, rules: SkillMatchingRules) -> bool:
    if len(left) < rules.fuzzy_min_token_length or len(right) < rules.fuzzy_min_token_length:
        return False
    longer = max(len(left), len(right))
    if longer == 0:
        return False
    gap_ratio = abs(len(left) - len(right)) / longer
    return gap_ratio <= rules.fuzzy_max_length_gap_ratio


def skills_match(required: str, candidate: str, *, rules: SkillMatchingRules) -> bool:
    """
    Return True when ``candidate`` satisfies ``required`` using configured priority:
    exact → normalized → alias/synonym → fuzzy.
    """
    if not required or not candidate:
        return False

    raw_required = required.strip().lower()
    raw_candidate = candidate.strip().lower()
    if raw_required == raw_candidate:
        return True

    norm_required = normalize_skill_token(required, rules)
    norm_candidate = normalize_skill_token(candidate, rules)
    if not norm_required or not norm_candidate:
        return False
    if norm_required == norm_candidate:
        return True

    if _is_blocked_pair(norm_required, norm_candidate, rules=rules):
        return False

    canon_required = _resolve_canonical(norm_required, rules)
    canon_candidate = _resolve_canonical(norm_candidate, rules)
    if canon_required == canon_candidate:
        return True

    if not rules.fuzzy_enabled:
        return False
    if _is_blocked_pair(canon_required, canon_candidate, rules=rules):
        return False
    if not _passes_fuzzy_guards(norm_required, norm_candidate, rules):
        return False

    similarity = _fuzzy_similarity(norm_required, norm_candidate)
    return similarity >= rules.fuzzy_min_similarity


def _extract_fallback_tokens(text: str, rules: SkillsScoringRules) -> List[str]:
    if not text:
        return []
    tokens: List[str] = []
    seen: set[str] = set()
    min_len = rules.fallback_min_token_length

    for chunk in _FALLBACK_SPLIT_RE.split(text):
        chunk = chunk.strip()
        if len(chunk) >= min_len and chunk.lower() not in seen:
            seen.add(chunk.lower())
            tokens.append(chunk)

    for word in _FALLBACK_WORD_RE.findall(text):
        if len(word) >= min_len and word.lower() not in seen:
            seen.add(word.lower())
            tokens.append(word)

    return tokens


def _count_required_matches(
    required_skills: List[str],
    candidate_skills: List[str],
    *,
    rules: SkillsScoringRules,
) -> int:
    matching_rules = rules.matching
    matches = 0
    for required in required_skills:
        if any(
            skills_match(required, candidate, rules=matching_rules)
            for candidate in candidate_skills
        ):
            matches += 1
    return matches


def calculate_skills_score(
    candidate_skills: List[str],
    required_skills: List[str],
    max_score: int,
    *,
    fallback_text: str = "",
    rules: SkillsScoringRules,
) -> Tuple[int, float]:
    """Return (points, match_ratio) where match_ratio is 0.0–1.0 over required skills."""
    if not required_skills:
        if not candidate_skills or not fallback_text:
            return 0, 0.0
        fallback_tokens = _extract_fallback_tokens(fallback_text, rules)
        if not fallback_tokens:
            return 0, 0.0
        matching_rules = rules.matching
        matches = sum(
            1
            for candidate in candidate_skills
            if any(
                skills_match(candidate, token, rules=matching_rules)
                for token in fallback_tokens
            )
        )
        if matches == 0:
            return 0, 0.0
        ratio = min(1.0, matches / rules.fallback_match_divisor)
        return min(max_score, int(max_score * ratio)), ratio

    if not candidate_skills:
        return 0, 0.0

    matches = _count_required_matches(required_skills, candidate_skills, rules=rules)
    ratio = matches / len(required_skills)
    return int(max_score * ratio), ratio


def contains_any_keyword(text: str, keywords: Tuple[str, ...]) -> bool:
    return any(keyword in text for keyword in keywords)
