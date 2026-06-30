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
_PHRASE_WORD_RE = re.compile(r"[a-zA-Z#+.\d]+")
_PAREN_VALUE_RE = re.compile(r"\(([^)]+)\)")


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


def _dedupe_variants(values: List[str], matching_rules: SkillMatchingRules) -> List[str]:
    deduped: List[str] = []
    seen: set[str] = set()
    for value in values:
        value = (value or "").strip()
        if not value:
            continue
        normalized = normalize_skill_token(value, matching_rules)
        if not normalized or normalized in seen:
            continue
        seen.add(normalized)
        deduped.append(value)
    return deduped


@lru_cache(maxsize=4)
def _phrase_alias_lookup(rules: SkillsScoringRules) -> dict[str, Tuple[str, ...]]:
    lookup: dict[str, Tuple[str, ...]] = {}
    matching_rules = rules.matching
    for group in rules.phrase_expansion.alias_groups:
        expanded = _dedupe_variants(list(group), matching_rules)
        if not expanded:
            continue
        for variant in expanded:
            lookup[normalize_skill_token(variant, matching_rules)] = tuple(expanded)
    return lookup


def _expand_required_skill_variants(required: str, rules: SkillsScoringRules) -> List[str]:
    matching_rules = rules.matching
    phrase_rules = rules.phrase_expansion
    variants: List[str] = [required]

    for paren_value in _PAREN_VALUE_RE.findall(required):
        variants.extend(_PHRASE_WORD_RE.findall(paren_value))

    stripped_required = _PAREN_VALUE_RE.sub(" ", required)
    phrase_tokens = _PHRASE_WORD_RE.findall(stripped_required)
    ignored = {
        normalize_skill_token(word, matching_rules)
        for word in phrase_rules.ignored_words
    }
    meaningful_tokens = [
        token
        for token in phrase_tokens
        if len(normalize_skill_token(token, matching_rules)) >= phrase_rules.min_token_length
        and normalize_skill_token(token, matching_rules) not in ignored
    ]
    if meaningful_tokens:
        variants.append(" ".join(meaningful_tokens))
        if len(meaningful_tokens) == 1:
            variants.append(meaningful_tokens[0])

    alias_lookup = _phrase_alias_lookup(rules)
    expanded_variants = _dedupe_variants(variants, matching_rules)
    for variant in list(expanded_variants):
        expanded_variants.extend(
            alias_lookup.get(normalize_skill_token(variant, matching_rules), ())
        )
    return _dedupe_variants(expanded_variants, matching_rules)


def _count_required_matches(
    required_skills: List[str],
    candidate_skills: List[str],
    *,
    rules: SkillsScoringRules,
) -> int:
    matching_rules = rules.matching
    matches = 0
    for required in required_skills:
        required_variants = _expand_required_skill_variants(required, rules)
        if any(
            any(
                skills_match(variant, candidate, rules=matching_rules)
                for variant in required_variants
            )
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


_NUMERIC_KEYWORD_RE = re.compile(r"^\d+$")


def matches_notice_period_keyword(text: str, keywords: Tuple[str, ...]) -> bool:
    """
    Match notice period keywords with word-boundary awareness for numeric values.

    Prevents "15" from matching "150 days" — uses word boundaries for numeric keywords
    while allowing substring matching for text keywords like "immediate".
    """
    if not text:
        return False
    for keyword in keywords:
        if _NUMERIC_KEYWORD_RE.match(keyword):
            pattern = rf"\b{re.escape(keyword)}\b"
            if re.search(pattern, text):
                return True
        elif keyword in text:
            return True
    return False
