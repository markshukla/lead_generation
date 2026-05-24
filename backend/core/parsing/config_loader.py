"""Load shared parsing word lists from YAML config files."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Any

_CONFIG_DIR = Path(__file__).resolve().parent / "config"


@lru_cache(maxsize=8)
def _load_yaml(filename: str) -> dict[str, Any]:
    import yaml

    path = _CONFIG_DIR / filename
    if not path.is_file():
        raise ValueError(f"Parsing config file not found: {path}")

    with path.open(encoding="utf-8") as handle:
        data = yaml.safe_load(handle)

    if not isinstance(data, dict):
        raise ValueError(f"Parsing config {filename} must contain a YAML mapping at the root.")
    return data


def _require_list(data: dict[str, Any], key: str, *, filename: str) -> list[Any]:
    value = data.get(key)
    if not isinstance(value, list) or not value:
        raise ValueError(f"Parsing config {filename} must define a non-empty list for {key!r}.")
    return value


def _require_mapping(data: dict[str, Any], key: str, *, filename: str) -> dict[str, Any]:
    value = data.get(key)
    if not isinstance(value, dict) or not value:
        raise ValueError(f"Parsing config {filename} must define a non-empty mapping for {key!r}.")
    return value


def load_skill_keywords() -> tuple[str, ...]:
    items = _require_list(_load_yaml("skills.yaml"), "keywords", filename="skills.yaml")
    return tuple(str(item) for item in items)


def load_title_keywords() -> frozenset[str]:
    items = _require_list(_load_yaml("titles.yaml"), "keywords", filename="titles.yaml")
    return frozenset(str(item).lower() for item in items)


def load_name_banned_words() -> frozenset[str]:
    items = _require_list(_load_yaml("banned_words.yaml"), "name_banned", filename="banned_words.yaml")
    return frozenset(str(item).lower() for item in items)


def load_experience_section_stop_words() -> frozenset[str]:
    items = _require_list(
        _load_yaml("banned_words.yaml"),
        "experience_section_stop",
        filename="banned_words.yaml",
    )
    return frozenset(str(item).lower() for item in items)


def load_resume_section_headers() -> dict[str, frozenset[str]]:
    resume = _require_mapping(_load_yaml("section_headers.yaml"), "resume", filename="section_headers.yaml")
    result: dict[str, frozenset[str]] = {}
    for key in ("header_hints", "suspicious_name_tokens", "experience_headings"):
        items = _require_list(resume, key, filename="section_headers.yaml")
        result[key] = frozenset(str(item).lower() for item in items)
    return result


def load_jd_section_headings() -> dict[str, list[str]]:
    jd = _require_mapping(_load_yaml("section_headers.yaml"), "jd", filename="section_headers.yaml")
    result: dict[str, list[str]] = {}
    for key in (
        "mandatory_skill_headings",
        "optional_skill_headings",
        "key_responsibility_headings",
        "metadata_stop_headings",
    ):
        items = _require_list(jd, key, filename="section_headers.yaml")
        result[key] = [str(item) for item in items]
    return result


def load_all_jd_section_stop_headings() -> list[str]:
    headings = load_jd_section_headings()
    return (
        headings["metadata_stop_headings"]
        + headings["mandatory_skill_headings"]
        + headings["optional_skill_headings"]
        + headings["key_responsibility_headings"]
    )
