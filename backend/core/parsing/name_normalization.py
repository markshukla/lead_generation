"""
Name normalization helpers for resume header parsing.

Shared by the rule-based parser and pipeline evaluation so honorific /
rank / suffix handling stays consistent and decoupled from merge logic.
"""

from __future__ import annotations

import re

from core.parsing.regex_patterns import EMAIL_RE, PHONE_RE, URL_RE

# Prefixes stripped before structural name validation (display form may retain them).
NAME_PREFIX_TOKENS: frozenset[str] = frozenset({
    "mr",
    "mrs",
    "ms",
    "miss",
    "dr",
    "prof",
    "professor",
    "capt",
    "captain",
    "lt",
    "lieutenant",
    "col",
    "colonel",
    "maj",
    "major",
    "cmdr",
    "commander",
    "brig",
    "brigadier",
    "gen",
    "general",
    "air",
    "marshal",
    "wing",
    "commodore",
    "adm",
    "admiral",
    "shri",
    "smt",
    "sri",
})

# Suffixes stripped before structural validation.
NAME_SUFFIX_TOKENS: frozenset[str] = frozenset({
    "retd",
    "ret",
    "retired",
    "phd",
    "ph",
    "d",
    "md",
    "mba",
    "ias",
    "ips",
    "ifs",
    "vsm",
    "sm",
    "kc",
    "pvsm",
    "avsm",
    "ysm",
    "ji",
})

_CONTACT_LABEL_RE = re.compile(
    r"\b(?:email|e-mail|phone|mobile|tel(?:ephone)?|contact(?:\s*(?:no\.?|number))?)\s*[:\-|]\s*",
    re.IGNORECASE,
)
_LABELED_PHONE_INLINE_RE = re.compile(
    r"(?:phone|mobile|tel(?:ephone)?|contact\s*(?:no\.?|number)?)\s*[:\-]\s*[+\d][+\d\s().-]{6,24}",
    re.IGNORECASE,
)
_PAREN_FRAGMENT_RE = re.compile(r"\([^)]*\)")
_TOKEN_RE = re.compile(r"[A-Za-z][A-Za-z'-]*|[A-Za-z]")
_MIN_CORE_NAME_TOKENS = 2
_MAX_CORE_NAME_TOKENS = 4
_MAX_DISPLAY_NAME_TOKENS = 8

# Tokens that indicate summary/objective lines rather than person names.
OBJECTIVE_NAME_TOKENS: frozenset[str] = frozenset({
    "seeking",
    "opportunities",
    "experienced",
    "objective",
    "summary",
    "profile",
    "aspiring",
    "looking",
    "enthusiastic",
    "motivated",
    "dynamic",
    "result",
    "oriented",
})


def _token_key(token: str) -> str:
    return token.lower().strip(".")


def strip_contact_fragments(line: str) -> str:
    """Remove email, phone, URL, and labeled contact segments from a header line."""
    result = line
    result = _LABELED_PHONE_INLINE_RE.sub(" ", result)
    result = EMAIL_RE.sub(" ", result)
    result = URL_RE.sub(" ", result)
    result = PHONE_RE.sub(" ", result)
    result = _CONTACT_LABEL_RE.sub(" ", result)
    return re.sub(r"\s+", " ", result).strip(" ,;|-")


def strip_parenthetical_fragments(text: str) -> str:
    return re.sub(r"\s+", " ", _PAREN_FRAGMENT_RE.sub(" ", text)).strip()


def extract_name_tokens(value: str) -> list[str]:
    cleaned = re.sub(r"[^A-Za-z .'-]", " ", value)
    return [token for token in cleaned.split() if token]


def split_prefix_core_suffix(tokens: list[str]) -> tuple[list[str], list[str], list[str]]:
    """Partition tokens into optional honorific prefix, core name, and suffix tokens."""
    if not tokens:
        return [], [], []

    prefix: list[str] = []
    suffix: list[str] = []
    index = 0
    while index < len(tokens) and _token_key(tokens[index]) in NAME_PREFIX_TOKENS:
        prefix.append(tokens[index])
        index += 1

    end = len(tokens)
    while end > index and _token_key(tokens[end - 1]) in NAME_SUFFIX_TOKENS:
        suffix.insert(0, tokens[end - 1])
        end -= 1

    core = tokens[index:end]
    return prefix, core, suffix


def looks_like_person_name_core(
    value: str,
    *,
    title_keywords: frozenset[str],
) -> bool:
    """
    Return ``True`` when ``value`` has a plausible person-name structure after
    honorific / suffix stripping. Allows single-letter initials (e.g. R K Sharma).
    """
    tokens = extract_name_tokens(strip_parenthetical_fragments(value))
    if not tokens or len(tokens) > _MAX_DISPLAY_NAME_TOKENS:
        return False

    _, core, _ = split_prefix_core_suffix(tokens)
    if not _MIN_CORE_NAME_TOKENS <= len(core) <= _MAX_CORE_NAME_TOKENS:
        return False

    for token in core:
        key = _token_key(token)
        if key in title_keywords or key in OBJECTIVE_NAME_TOKENS:
            return False
        if len(token) == 1:
            if not re.fullmatch(r"[A-Za-z]", token):
                return False
            continue
        if not re.fullmatch(r"[A-Za-z][A-Za-z'-]*", token):
            return False

    alpha_tokens = [token for token in core if len(token) > 1 or token.isalpha()]
    if len(alpha_tokens) < 1:
        return False

    long_tokens = [token for token in core if len(token) > 1]
    return len(long_tokens) >= 1


def format_display_name(value: str) -> str:
    """Normalize whitespace and punctuation for a extracted display name."""
    cleaned = strip_parenthetical_fragments(value)
    cleaned = re.sub(r"[^A-Za-z .'-]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .'-")
    tokens = cleaned.split()
    if len(tokens) > _MAX_DISPLAY_NAME_TOKENS:
        tokens = tokens[:_MAX_DISPLAY_NAME_TOKENS]
    return " ".join(tokens)


def is_honorific_prefix_token(token: str) -> bool:
    return _token_key(token) in NAME_PREFIX_TOKENS


def contains_objective_token(value: str) -> bool:
    return any(_token_key(token) in OBJECTIVE_NAME_TOKENS for token in extract_name_tokens(value))
