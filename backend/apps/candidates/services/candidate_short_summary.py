"""
Generate and persist a report-friendly short summary for a candidate.

Phase 1 uses only: years_of_experience, skills, current_title, current_company,
and resume_raw_text. AI is preferred when configured; rules fill gaps on failure.
"""

from __future__ import annotations

import json
import logging
import re
from decimal import Decimal
from typing import Any

from django.db import transaction
from apps.candidates.models import Candidate
from core.ai.gemini_client import GeminiCallError, configure_gemini_api, generate_json_content

logger = logging.getLogger(__name__)

SUMMARY_INPUT_FIELDS: frozenset[str] = frozenset({
    "years_of_experience",
    "skills",
    "current_title",
    "current_company",
    "resume_raw_text",
})

MAX_CORE_SKILLS = 15
MAX_RESUME_SNIPPET_CHARS = 12_000
MAX_SUMMARY_CHARS = 500
MAX_PROJECTS_SEGMENT_CHARS = 280

_PROJECTS_SECTION_HEADING = re.compile(
    r"^(?:projects?|personal projects?|key projects?|selected projects?)\s*[:\-]?\s*$",
    re.IGNORECASE,
)
_PROJECTS_SECTION_HEADING_EXPANDED = re.compile(
    r"^(?:(?:personal|professional|academic|key|selected|major|relevant|technical|notable|side)\s+)?"
    r"(?:achievements?\s*[/&\-]?\s*)?projects?(?:\s*[/&\-]\s*achievements?)?\s*[:\-]?\s*$",
    re.IGNORECASE,
)
_NEXT_SECTION_HEADING = re.compile(
    r"^(?:experience|work experience|employment|education|skills|certifications?|"
    r"summary|profile|objective|achievements|references|declaration|"
    r"core competencies|certification and awards|competencies|awards)\b",
    re.IGNORECASE,
)
_TECH_LABEL = re.compile(r"^(?:technologies|technology|tech stack|tech|tools)\s*[:\-]\s*(.+)$", re.IGNORECASE)
_LABELED_PROJECT_FIELD = re.compile(
    r"^(project|description|technologies|technology|tech stack|tech|tools)\s*[:\-]\s*(.+)$",
    re.IGNORECASE,
)
_PROJECT_SPLIT = re.compile(r"\s*[|]\s*")
_WORK_VERB_START = re.compile(
    r"^(?:developed|developing|led|leading|built|building|implemented|implementing|"
    r"designed|designing|managed|managing|supported|supporting|created|creating|"
    r"worked|utilized|integrated|performed|conducted|applied|replicated)\b",
    re.IGNORECASE,
)
_PIPE_PROJECT_LINK = re.compile(r"^(.+?)\s*\|\s*(Live|GitHub)\s*$", re.IGNORECASE)
_PIPE_LIVE_TITLE = _PIPE_PROJECT_LINK
_ACTION_IMPACT_LINE = re.compile(r"^(?:action|what|impact)\s*[:\-]", re.IGNORECASE)
_INLINE_IMPACT_WHAT = re.compile(r"\|\s*(?:Impact|What)\s*[:\-]", re.IGNORECASE)
_EMPLOYMENT_DATE = re.compile(r"\d{4}\s*[-–]\s*\d{4}|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b.*\bPresent\b", re.I)

_PROJECTS_HEADING_MAX_LEN = 72
_PROJECTS_HEADING_SCORE_THRESHOLD = 0.65
_PROJECT_TITLE_MAX_LEN = 80
_PROJECT_MIN_CONFIDENCE = 0.45
_PROJECT_QUALIFIERS = frozenset({
    "personal", "professional", "academic", "key", "selected", "major",
    "relevant", "technical", "notable", "side",
})


def has_short_summary_inputs(candidate: Candidate) -> bool:
    if candidate.years_of_experience is not None:
        return True
    if (candidate.current_title or "").strip():
        return True
    if (candidate.current_company or "").strip():
        return True
    if candidate.skills and any(str(s).strip() for s in candidate.skills):
        return True
    if (candidate.resume_raw_text or "").strip():
        return True
    if (getattr(candidate, "resume_ai_recovery_text", None) or "").strip():
        return True
    return False


def summary_inputs_changed_on_update(
    validated_data: dict,
    *,
    resume_updated: bool,
) -> bool:
    if resume_updated:
        return True
    return bool(SUMMARY_INPUT_FIELDS.intersection(validated_data))


def build_summary_input_payload(candidate: Candidate) -> dict[str, Any]:
    skills = [
        str(s).strip()
        for s in (candidate.skills or [])
        if str(s).strip()
    ][:MAX_CORE_SKILLS]
    from apps.candidates.ats.text_sources import get_resume_text_for_parsing

    raw = get_resume_text_for_parsing(candidate)
    if len(raw) > MAX_RESUME_SNIPPET_CHARS:
        raw = raw[:MAX_RESUME_SNIPPET_CHARS]
    yoe = candidate.years_of_experience
    if isinstance(yoe, Decimal):
        yoe = float(yoe)
    return {
        "years_of_experience": yoe,
        "skills": skills,
        "current_title": (candidate.current_title or "").strip(),
        "current_company": (candidate.current_company or "").strip(),
        "resume_raw_text": raw,
    }


def _normalize_summary_text(text: str | None, *, max_chars: int = MAX_SUMMARY_CHARS) -> str | None:
    if not text:
        return None
    cleaned = re.sub(r"\s+", " ", str(text).strip())
    if not cleaned:
        return None
    if len(cleaned) > max_chars:
        cleaned = cleaned[: max_chars - 1].rstrip() + "…"
    return cleaned


def _looks_like_technology_list(text: str) -> bool:
    cleaned = text.strip()
    if not cleaned:
        return False
    lower = cleaned.lower()
    if any(keyword in lower for keyword in ("develop", "built", "implemented", "designed", "created", "worked")):
        return False
    tokens = [token.strip() for token in re.split(r"[,/]", cleaned) if token.strip()]
    if len(tokens) < 2:
        return False
    return all(len(token.split()) <= 3 for token in tokens)


def _strip_resume_body_for_parsing(raw: str) -> str:
    text = raw.replace("\r\n", "\n").strip()
    marker = "Resume Details:"
    if marker in text:
        return text.split(marker, 1)[1].strip()
    if text.startswith("Candidate Profile Overview:"):
        split_at = text.find("\n\n")
        if split_at != -1:
            return text[split_at:].strip()
    return text


def _normalize_parsing_lines(raw: str) -> list[str]:
    lines: list[str] = []
    prev_nonempty: str | None = None
    for raw_line in raw.replace("\r\n", "\n").split("\n"):
        line = raw_line.strip()
        if line:
            if line == prev_nonempty:
                continue
            prev_nonempty = line
        else:
            prev_nonempty = None
        lines.append(line)
    return lines


def _line_has_projects_section_token(line: str) -> bool:
    return bool(re.search(r"\bprojects\b", line, re.IGNORECASE)) or bool(
        re.match(r"^project\s*[:\-]?\s*$", line, re.IGNORECASE)
    )


def _normalize_projects_section_heading_line(line: str) -> str:
    """Strip PDF column noise before a trailing PROJECTS / Key Projects token."""
    stripped = line.strip()
    if not stripped:
        return stripped
    match = re.search(
        r"\b((?:(?:key|major|selected|personal|technical|notable|relevant|academic)\s+)?"
        r"(?:achievements?\s*[/&\-]?\s*)?projects?)\s*:?\s*$",
        stripped,
        re.IGNORECASE,
    )
    if match:
        return stripped[match.start(1) :].strip()
    return stripped


def _is_combined_projects_achievements_heading(line: str) -> bool:
    lower = line.lower()
    return (
        "project" in lower
        and "achievement" in lower
        and len(line.split()) <= 8
        and len(line) <= _PROJECTS_HEADING_MAX_LEN
    )


def _score_projects_section_heading(line: str, *, line_index: int, lines: list[str]) -> float:
    del line_index, lines
    stripped = line.strip()
    if not stripped or not _line_has_projects_section_token(stripped):
        return 0.0
    if len(stripped) > _PROJECTS_HEADING_MAX_LEN:
        return 0.0
    if _WORK_VERB_START.match(stripped):
        return 0.0
    if len(stripped.split()) > 12:
        return 0.0
    if _EMPLOYMENT_DATE.search(stripped):
        return 0.0

    if _PROJECTS_SECTION_HEADING.match(stripped) or _PROJECTS_SECTION_HEADING_EXPANDED.match(stripped):
        return 1.0

    lower = stripped.lower()
    words = lower.split()
    score = 0.35

    if words and words[-1].rstrip(":") in ("projects", "project"):
        score += 0.25
    elif re.search(r"\bprojects\b", lower):
        score += 0.15
    else:
        return 0.0

    if _is_combined_projects_achievements_heading(stripped):
        score += 0.25

    if words and words[0] in _PROJECT_QUALIFIERS:
        score += 0.2

    if stripped.count(" o ") >= 2 or (stripped.count(",") >= 3 and len(stripped) > 40):
        score -= 0.45

    if len(words) > 6 and not _is_combined_projects_achievements_heading(stripped):
        if not re.search(r"\bprojects\b", lower) or words[-1].rstrip(":") not in ("projects", "project"):
            return 0.0

    if re.search(r"\bproject\b", lower) and not re.search(r"\bprojects\b", lower):
        if len(words) != 1 and not (len(words) == 2 and words[0] in _PROJECT_QUALIFIERS):
            return 0.0

    return min(1.0, max(0.0, score))


def _is_section_end_line(line: str) -> bool:
    if _is_combined_projects_achievements_heading(line):
        return False
    if _PROJECTS_SECTION_HEADING.match(line) or _PROJECTS_SECTION_HEADING_EXPANDED.match(line):
        return False
    return bool(_NEXT_SECTION_HEADING.match(line))


def _find_section_end(lines: list[str], start_after_heading: int) -> int:
    for idx in range(start_after_heading, len(lines)):
        line = lines[idx]
        if not line:
            continue
        if _is_section_end_line(line):
            return idx
    return len(lines)


def _is_embedded_project_title_line(line: str) -> bool:
    stripped = line.strip()
    if not stripped or _WORK_VERB_START.match(stripped):
        return False
    if _has_pipe_project_link(stripped) or _INLINE_IMPACT_WHAT.search(stripped):
        return False
    words = stripped.split()
    if not 2 <= len(words) <= 4:
        return False
    tail = words[-1].lower().rstrip(":")
    if tail not in ("project", "projects"):
        return False
    return all(word[0].isupper() for word in words if word)


def _find_project_blocks_fallback(lines: list[str]) -> list[list[str]]:
    anchor_indices: list[int] = []
    for idx, line in enumerate(lines):
        if not line:
            continue
        if _has_pipe_project_link(line) or _is_embedded_project_title_line(line):
            anchor_indices.append(idx)
    if not anchor_indices:
        return []

    blocks: list[list[str]] = []
    for j, start in enumerate(anchor_indices):
        next_anchor = anchor_indices[j + 1] if j + 1 < len(anchor_indices) else len(lines)
        segment_end = _find_section_end(lines, start + 1)
        end = min(next_anchor, segment_end)
        chunk = [line.strip() for line in lines[start:end] if line.strip()]
        if chunk:
            blocks.append(_merge_action_what_impact_lines(chunk))
    return blocks


def _find_projects_section_window(lines: list[str]) -> tuple[int, int] | None:
    best_score = 0.0
    best_idx = -1
    for idx, line in enumerate(lines):
        if not line:
            continue
        heading_candidates = {line, _normalize_projects_section_heading_line(line)}
        score = 0.0
        for candidate_line in heading_candidates:
            if not candidate_line:
                continue
            score = max(
                score,
                _score_projects_section_heading(candidate_line, line_index=idx, lines=lines),
            )
        if score > best_score:
            best_score = score
            best_idx = idx
    if best_idx < 0 or best_score < _PROJECTS_HEADING_SCORE_THRESHOLD:
        return None
    start = best_idx + 1
    end = _find_section_end(lines, start)
    if start >= end:
        return None
    return start, end


def _project_title_from_pipe_live_prefix(before_live: str) -> tuple[str, str]:
    """
    Split text before '| Live' into a short project title and optional description prefix.
    Handles verb-led PDF lines like 'Led the development of … Gradpath | Live'.
    """
    before = before_live.strip()
    if not before:
        return "", ""
    words = before.split()
    if len(words) <= 5 and not _WORK_VERB_START.match(before):
        return before, ""
    if _WORK_VERB_START.match(before) or len(words) > 5:
        for size in (3, 2, 1):
            if len(words) < size:
                continue
            candidate_words = words[-size:]
            if not all(word and word[0].isupper() for word in candidate_words):
                continue
            candidate = " ".join(candidate_words)
            if _WORK_VERB_START.match(candidate):
                continue
            return candidate, " ".join(words[:-size]).strip()
    return before, ""


def _has_pipe_project_link(line: str) -> bool:
    return bool(_PIPE_PROJECT_LINK.match(line.strip()))


def _strip_leading_bullet(line: str) -> str:
    return re.sub(r"^[\-\*•]\s+", "", line.strip()).strip()


def _is_description_continuation_line(line: str, previous_line: str | None) -> bool:
    stripped = line.strip()
    if not stripped or not previous_line:
        return False
    if _has_pipe_project_link(stripped):
        return False
    if _ACTION_IMPACT_LINE.match(stripped):
        return False
    if _INLINE_IMPACT_WHAT.search(stripped):
        return False
    words = stripped.split()
    if _has_pipe_project_link(previous_line):
        return False
    if len(words) == 1 and words[0].islower():
        return True
    if stripped.startswith(("and ", "or ")):
        return True
    if stripped[0].islower() and not _WORK_VERB_START.match(stripped):
        prev = previous_line.strip()
        if prev and not prev.endswith(".") and not _has_pipe_project_link(prev):
            return True
    return False


def _is_strong_project_title(title: str) -> bool:
    cleaned = title.strip()
    if not cleaned:
        return False
    if cleaned.islower():
        return False
    if len(cleaned.split()) == 1 and cleaned[0].islower():
        return False
    if _WORK_VERB_START.match(cleaned):
        return False
    if _INLINE_IMPACT_WHAT.search(cleaned):
        return False
    return True


def _extract_project_title_from_line(line: str) -> str | None:
    stripped = _strip_leading_bullet(line)
    if not stripped:
        return None
    if _ACTION_IMPACT_LINE.match(stripped) or _INLINE_IMPACT_WHAT.search(stripped):
        return None
    live_match = _PIPE_PROJECT_LINK.match(stripped)
    if live_match:
        title, _prefix = _project_title_from_pipe_live_prefix(live_match.group(1).strip())
        return title[:120] or None
    dash_parts = re.split(r"\s+[—–-]\s+", stripped, maxsplit=1)
    if len(dash_parts) == 2 and len(dash_parts[0].split()) <= 8:
        title = dash_parts[0].strip()
        return title if _is_strong_project_title(title) else None
    words = stripped.split()
    if (
        len(stripped) <= _PROJECT_TITLE_MAX_LEN
        and len(words) <= 8
        and not _WORK_VERB_START.match(stripped)
        and not _ACTION_IMPACT_LINE.match(stripped)
        and not stripped.endswith(".")
        and stripped[0].isupper()
        and not (len(words) == 1 and words[0].islower())
    ):
        return stripped
    return None


def _merge_action_what_impact_lines(block: list[str]) -> list[str]:
    if not block:
        return []
    merged: list[str] = []
    for line in block:
        stripped = line.strip()
        if not stripped:
            continue
        if _ACTION_IMPACT_LINE.match(stripped) and merged:
            if _has_pipe_project_link(merged[-1]):
                merged.append(stripped)
            else:
                merged[-1] = f"{merged[-1]} {stripped}".strip()
        else:
            merged.append(stripped)
    return merged


def _is_title_like_project_line(line: str) -> bool:
    return _extract_project_title_from_line(line) is not None


def _is_new_project_boundary(line: str, block_lines: list[str]) -> bool:
    if not block_lines:
        return False
    stripped = line.strip()
    if not stripped:
        return False
    if _is_description_continuation_line(stripped, block_lines[-1]):
        return False
    if re.match(r"^[\-\*•]\s+", stripped) or re.match(r"^\d+[\.)]\s+", stripped):
        return True
    if _has_pipe_project_link(stripped):
        return True
    if _ACTION_IMPACT_LINE.match(stripped):
        return False
    if _WORK_VERB_START.match(stripped):
        return False
    if _INLINE_IMPACT_WHAT.search(stripped):
        return False
    title = _extract_project_title_from_line(stripped)
    if not title or not _is_strong_project_title(title):
        return False
    dash_parts = re.split(r"\s+[—–-]\s+", stripped, maxsplit=1)
    if len(dash_parts) == 2 and len(dash_parts[0].split()) <= 8:
        return len(block_lines) >= 1
    if any(_has_pipe_project_link(block_line) for block_line in block_lines):
        return True
    first_title = _extract_project_title_from_line(block_lines[0])
    if (
        first_title
        and title != first_title
        and _is_strong_project_title(title)
        and len(block_lines) >= 1
    ):
        return True
    if len(block_lines) == 1 and not block_lines[0].rstrip().endswith("."):
        if first_title and _is_strong_project_title(first_title) and len(first_title.split()) <= 8:
            return True
    return False


def _append_line_to_block(block: list[str], line: str) -> None:
    stripped = line.strip()
    if not stripped:
        return
    if block and _has_pipe_project_link(block[-1]):
        block.append(stripped)
        return
    if block and _is_description_continuation_line(stripped, block[-1]):
        block[-1] = f"{block[-1]} {stripped}".strip()
        return
    if (
        block
        and len(stripped) < 40
        and stripped[0].islower()
        and not _has_pipe_project_link(stripped)
        and not _is_title_like_project_line(stripped)
    ):
        block[-1] = f"{block[-1]} {stripped}".strip()
    else:
        block.append(stripped)


def _split_project_blocks(lines: list[str], start: int, end: int) -> list[list[str]]:
    blocks: list[list[str]] = []
    current: list[str] = []
    for idx in range(start, end):
        line = lines[idx]
        if not line:
            if current:
                blocks.append(current)
                current = []
            continue
        if not current:
            _append_line_to_block(current, line)
            continue
        if _is_new_project_boundary(line, current):
            blocks.append(current)
            current = [line.strip()]
        else:
            _append_line_to_block(current, line)
    if current:
        blocks.append(current)
    return [block for block in blocks if block]


def _normalize_project_block_from_labeled_parts(block: list[str]) -> str | None:
    joined = " | ".join(part.strip() for part in block if part.strip())
    if not joined:
        return None

    parts = [part.strip() for part in _PROJECT_SPLIT.split(joined) if part.strip()]
    project = ""
    description = ""
    technologies = ""
    unlabeled: list[str] = []

    for part in parts:
        labeled_match = _LABELED_PROJECT_FIELD.match(part)
        if labeled_match:
            field = labeled_match.group(1).lower()
            value = labeled_match.group(2).strip()
            if field == "project":
                project = value
            elif field == "description":
                description = value
            else:
                technologies = value
            continue
        unlabeled.append(part)

    if unlabeled and not project:
        first = unlabeled.pop(0)
        dash_parts = re.split(r"\s+[—–-]\s+", first, maxsplit=1)
        if len(dash_parts) == 2:
            project = dash_parts[0].strip()
            rhs = dash_parts[1].strip()
            if _looks_like_technology_list(rhs):
                technologies = rhs
            else:
                description = rhs
        else:
            project = first

    for part in unlabeled:
        tech_match = _TECH_LABEL.match(part)
        if tech_match and not technologies:
            technologies = tech_match.group(1).strip()
            continue
        if not description:
            description = part
        elif not technologies and _looks_like_technology_list(part):
            technologies = part
        else:
            description = f"{description} {part}".strip()

    if not project:
        return None

    fields = [f"Project: {project}"]
    if description:
        fields.append(f"Description: {description}")
    if technologies:
        fields.append(f"Technologies: {technologies}")
    return " | ".join(fields)


def _normalize_project_block(block: list[str]) -> str | None:
    block = _merge_action_what_impact_lines(block)
    if not block:
        return None

    first_lower = block[0].lower()
    if first_lower.startswith("project:") or " | project:" in first_lower:
        return _normalize_project_block_from_labeled_parts(block)

    first = block[0]
    project = ""
    description_parts: list[str] = []

    live_match = _PIPE_PROJECT_LINK.match(first)
    if not live_match and re.search(r"\|\s*(?:Live|GitHub)\b", first, re.IGNORECASE):
        anchor_match = re.match(r"^(.+?\|\s*(?:Live|GitHub))\s*(.+)$", first, re.IGNORECASE)
        if anchor_match:
            first = anchor_match.group(1).strip()
            description_parts.append(anchor_match.group(2).strip())
            live_match = _PIPE_PROJECT_LINK.match(first)
    if live_match:
        project, desc_prefix = _project_title_from_pipe_live_prefix(live_match.group(1).strip())
        if desc_prefix:
            description_parts.append(desc_prefix)
        tail = first[live_match.end() :].strip() if live_match.end() < len(first) else ""
        if tail:
            description_parts.append(tail)
    else:
        dash_parts = re.split(r"\s+[—–-]\s+", first, maxsplit=1)
        if len(dash_parts) == 2 and len(dash_parts[0].split()) <= 10:
            project = dash_parts[0].strip()
            rhs = dash_parts[1].strip()
            if _looks_like_technology_list(rhs):
                description_parts.append(rhs)
            else:
                description_parts.append(rhs)
        else:
            title = _extract_project_title_from_line(first)
            if title and _WORK_VERB_START.match(first):
                project = title
            elif title and not _WORK_VERB_START.match(first):
                project = title
            elif _WORK_VERB_START.match(first):
                description_parts.append(first)
                project = ""
            else:
                project = first.strip()

    for line in block[1:]:
        tech_match = _TECH_LABEL.match(line)
        if tech_match:
            description_parts.append(line)
        else:
            description_parts.append(line)

    description = " ".join(description_parts).strip()
    technologies = ""
    tech_inline = re.search(
        r"(?:Technologies|Technology|Tech stack|Tools)\s*[:\-]\s*(.+)$",
        description,
        re.IGNORECASE,
    )
    if tech_inline:
        technologies = tech_inline.group(1).strip()
        description = description[: tech_inline.start()].strip(" .|")

    if not project and description:
        fallback = _extract_project_title_from_line(description.split(".")[0])
        if fallback:
            project = fallback

    if not project:
        return None

    project = re.sub(r"\s+", " ", project).strip()
    description = re.sub(r"\s+", " ", description).strip()

    fields = [f"Project: {project}"]
    if description:
        fields.append(f"Description: {description}")
    if technologies:
        fields.append(f"Technologies: {technologies}")
    return " | ".join(fields)


def _score_normalized_project(block: list[str], normalized: str | None) -> float:
    if not normalized or not normalized.startswith("Project:"):
        return 0.0
    name_match = re.match(r"Project:\s*(.+?)(?:\s*\||$)", normalized)
    raw_name = name_match.group(1).strip() if name_match else ""
    name = raw_name.lower()
    if not name:
        return 0.0
    if _EMPLOYMENT_DATE.search(name):
        return 0.0
    if len(name) > 100:
        return 0.2
    if len(raw_name.split()) == 1 and raw_name.islower():
        return 0.0
    if _INLINE_IMPACT_WHAT.search(raw_name) or "| impact" in name:
        return 0.0
    if not any(_has_pipe_project_link(line) for line in block):
        name_words = raw_name.split()
        if name_words and all(word.islower() for word in name_words):
            return 0.0
    score = 0.5
    if len(block) >= 2:
        score += 0.15
    if any(_has_pipe_project_link(line) for line in block):
        score += 0.25
    if "Description:" in normalized:
        score += 0.1
        desc_match = re.search(r"Description:\s*(.+?)(?:\s*\|\s*Technologies:|$)", normalized)
        if desc_match and len(desc_match.group(1).strip()) > 40:
            score += 0.05
    title_words = raw_name.split()
    if len(title_words) >= 2 and all(word[0].isupper() for word in title_words if word):
        score += 0.1
    generic_titles = frozenset({"project", "financial project", "projects"})
    if name in generic_titles and len(block) < 2:
        return 0.0
    if _WORK_VERB_START.match(name):
        score -= 0.3
    if len(raw_name.split()) == 1 and raw_name.islower():
        score -= 0.35
    return min(1.0, max(0.0, score))


def _project_name_from_normalized(normalized: str) -> str:
    name_match = re.match(r"Project:\s*(.+?)(?:\s*\||$)", normalized)
    return (name_match.group(1).strip() if name_match else "").lower()


def _cap_normalized_project_entry(normalized: str, max_chars: int) -> str:
    if len(normalized) <= max_chars:
        return normalized
    name_match = re.match(r"Project:\s*(.+?)(?:\s*\|\s*Description:|\s*\|\s*Technologies:|$)", normalized)
    project_name = name_match.group(1).strip() if name_match else ""
    prefix = f"Project: {project_name}"
    remainder = normalized[len(prefix) :].lstrip()
    if not remainder.startswith("|"):
        return _normalize_summary_text(normalized, max_chars=max_chars) or normalized[:max_chars]
    budget = max(20, max_chars - len(prefix) - 3)
    if len(remainder) <= budget:
        return normalized
    return f"{prefix} {remainder[:budget].rstrip()}…"


def _select_projects(blocks: list[list[str]], *, max_projects: int = 3) -> list[list[str]]:
    scored: list[tuple[float, int, list[str], str]] = []
    for idx, block in enumerate(blocks):
        normalized = _normalize_project_block(block)
        confidence = _score_normalized_project(block, normalized)
        if confidence >= _PROJECT_MIN_CONFIDENCE and normalized:
            scored.append((confidence, idx, block, _project_name_from_normalized(normalized)))
    scored.sort(key=lambda item: (-item[0], item[1]))
    selected: list[list[str]] = []
    seen_names: set[str] = set()
    for _conf, _idx, block, name_key in scored:
        if name_key and name_key in seen_names:
            continue
        if name_key:
            seen_names.add(name_key)
        selected.append(block)
        if len(selected) >= max_projects:
            break
    return selected


def build_rules_summary_projects(candidate: Candidate) -> str | None:
    """Extract notable project entries from a resume Projects section when present."""
    from apps.candidates.ats.text_sources import get_resume_text_for_parsing

    raw = get_resume_text_for_parsing(candidate)
    if not raw:
        return None

    body = _strip_resume_body_for_parsing(raw)
    lines = _normalize_parsing_lines(body)
    window = _find_projects_section_window(lines)
    if window:
        start, end = window
        blocks = _split_project_blocks(lines, start, end)
    else:
        blocks = _find_project_blocks_fallback(lines)
    if not blocks:
        return None
    blocks = _select_projects(blocks, max_projects=3)
    if not blocks:
        return None

    normalized = [
        entry
        for entry in (_normalize_project_block(block) for block in blocks)
        if entry
    ]
    if not normalized:
        return None

    per_entry_cap = max(72, MAX_PROJECTS_SEGMENT_CHARS // len(normalized))
    capped = [_cap_normalized_project_entry(entry, per_entry_cap) for entry in normalized]
    return _normalize_summary_text("; ".join(capped), max_chars=MAX_PROJECTS_SEGMENT_CHARS)


def _finalize_short_summary_with_projects(parts: list[str], projects: str | None) -> str | None:
    """Join intro sentences with a project segment without dropping the project tail."""
    if not parts and not projects:
        return None
    intro = ". ".join(parts) + "." if parts else ""
    if not projects:
        return _normalize_summary_text(intro) if intro else None
    suffix = f"Notable projects include {projects}."
    if not intro:
        return _normalize_summary_text(suffix)
    combined = f"{intro.rstrip('.')}. {suffix}"
    if len(combined) <= MAX_SUMMARY_CHARS:
        return re.sub(r"\s+", " ", combined.strip())
    max_intro = MAX_SUMMARY_CHARS - len(suffix) - 2
    if max_intro < 24:
        return _normalize_summary_text(suffix)
    intro_trim = intro[:max_intro].rstrip(" .,") + "…"
    return f"{intro_trim}. {suffix}"


def build_rules_short_summary(candidate: Candidate) -> str | None:
    """Deterministic one- or two-line summary from structured fields only."""
    payload = build_summary_input_payload(candidate)
    title = payload["current_title"]
    company = payload["current_company"]
    yoe = payload["years_of_experience"]
    skills = payload["skills"]

    parts: list[str] = []
    if title and company:
        parts.append(f"{title} at {company}")
    elif title:
        parts.append(title)
    elif company:
        parts.append(f"Currently at {company}")

    if yoe is not None:
        exp = f"{yoe:g} years of experience" if isinstance(yoe, (int, float)) else f"{yoe} years of experience"
        if parts:
            parts[0] = f"{parts[0]} with {exp}"
        else:
            parts.append(f"Professional with {exp}")

    if skills:
        skill_text = ", ".join(skills[:8])
        if parts:
            parts.append(f"Core skills include {skill_text}")
        else:
            parts.append(f"Core skills: {skill_text}")

    if not parts and payload["resume_raw_text"]:
        snippet = payload["resume_raw_text"][:240].strip()
        if snippet:
            parts.append(snippet)

    projects = build_rules_summary_projects(candidate)
    if not parts and not projects:
        return None
    return _finalize_short_summary_with_projects(parts, projects)


def _build_ai_prompt(payload: dict[str, Any]) -> str:
    yoe_line = (
        f"Years of experience: {payload['years_of_experience']}"
        if payload.get("years_of_experience") is not None
        else "Years of experience: (not provided)"
    )
    skills_line = (
        f"Core skills: {', '.join(payload['skills'])}"
        if payload.get("skills")
        else "Core skills: (not provided)"
    )
    title_line = payload.get("current_title") or "(not provided)"
    company_line = payload.get("current_company") or "(not provided)"
    resume_block = payload.get("resume_raw_text") or "(no resume text)"

    return f"""You are an expert recruiter writing a concise candidate overview for an internal shortlist report.

Use ONLY the structured fields and resume excerpt below. Do not invent employers, titles, skills, or experience.

Write 1-3 complete sentences (max 450 characters) suitable for a "Short Summary" report column.
Include role, tenure signal, core skills, and up to 3 notable projects from the resume when clearly stated.
When projects are available, append them in this exact format inside the short summary text:
Notable projects include Project: <name> | Description: <candidate contribution/work when available> | Technologies: <tech stack when available>; Project: <name> | ...
Only include Description or Technologies when the resume explicitly supports them.

OUTPUT FORMAT (JSON ONLY):
Return ONLY a valid JSON object (no markdown):
{{
  "short_summary": "<your summary including projects when available>"
}}

{yoe_line}
Current title: {title_line}
Current company: {company_line}
{skills_line}

Resume excerpt:
```
{resume_block}
```
"""


def _append_projects_to_summary(summary: str | None, projects: str | None) -> str | None:
    """Merge legacy separate project text into one short_summary string."""
    summary = _normalize_summary_text(summary if isinstance(summary, str) else None)
    projects = _normalize_summary_text(projects if isinstance(projects, str) else None)
    if summary and projects:
        if projects.lower() in summary.lower():
            return summary
        base = summary.rstrip(".")
        return _normalize_summary_text(f"{base}. Notable projects include {projects}.")
    return summary or projects


def generate_ai_short_summary(
    candidate: Candidate,
    payload: dict[str, Any] | None = None,
) -> str | None:
    if not configure_gemini_api():
        logger.info(
            "candidate_short_summary_gemini_not_configured candidate_id=%s",
            candidate.pk,
        )
        return None

    payload = payload or build_summary_input_payload(candidate)
    prompt = _build_ai_prompt(payload)
    log_context = {"candidate_id": candidate.pk, "purpose": "short_summary"}

    try:
        result = generate_json_content(prompt, temperature=0.2, log_context=log_context)
        parsed = json.loads(result.text)
    except json.JSONDecodeError as exc:
        logger.warning(
            "candidate_short_summary_json_error candidate_id=%s error=%s",
            candidate.pk,
            exc,
        )
        return None
    except GeminiCallError as exc:
        logger.warning(
            "candidate_short_summary_gemini_error candidate_id=%s error=%s",
            candidate.pk,
            exc,
        )
        return None

    if not isinstance(parsed, dict):
        return None
    raw_summary = parsed.get("short_summary") or parsed.get("summary")
    raw_projects = parsed.get("summary_projects") or parsed.get("projects")
    return _append_projects_to_summary(
        raw_summary if isinstance(raw_summary, str) else None,
        raw_projects if isinstance(raw_projects, str) else None,
    )


def refresh_candidate_short_summary(candidate: Candidate, *, use_ai: bool = True) -> bool:
    """
    Generate short summary (AI preferred, rules fallback) and persist on the candidate.
    Returns True when a non-empty summary was saved.
    """
    if not candidate.pk:
        return False
    if not has_short_summary_inputs(candidate):
        if candidate.short_summary:
            candidate.short_summary = None
            candidate.save(update_fields=["short_summary", "updated_at"])
        return False

    payload = build_summary_input_payload(candidate)
    summary: str | None = None
    if use_ai:
        summary = generate_ai_short_summary(candidate, payload)
    if not summary:
        summary = build_rules_short_summary(candidate)
    else:
        summary = _append_projects_to_summary(summary, build_rules_summary_projects(candidate))

    if not summary:
        return False

    candidate.short_summary = summary
    candidate.save(update_fields=["short_summary", "updated_at"])
    logger.info(
        "candidate_short_summary_updated candidate_id=%s len=%s",
        candidate.pk,
        len(summary),
    )
    return True


def dispatch_refresh_candidate_short_summary(
    candidate_id: int,
    *,
    trigger: str = "candidate_update",
) -> None:
    """Regenerate short summary after the current transaction commits (sync for reliability)."""

    def _dispatch() -> None:
        candidate = Candidate.objects.filter(pk=candidate_id, is_active=True).first()
        if not candidate:
            return
        try:
            refresh_candidate_short_summary(candidate)
        except Exception as exc:
            logger.exception(
                "candidate_short_summary_refresh_failed candidate_id=%s trigger=%s error=%s",
                candidate_id,
                trigger,
                exc,
            )

    transaction.on_commit(_dispatch)
