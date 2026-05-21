"""
Job Service
===========
Business logic for JobDescription CRUD and retrieval.
"""

import re
import html
from typing import Optional

from django.db import transaction
from django.db.models import Max

from apps.candidates import selectors as candidate_selectors
from apps.candidates.best_job_match import (
    build_match_params,
    describe_match,
    match_params_nonempty,
)
from apps.candidates.best_job_match_union import combined_best_match_queryset, linked_candidates_by_job
from apps.candidates.services import resume_service
from apps.jobs import selectors as job_selectors
from apps.jobs.models import JobDescription
from apps.leads.models import Lead
from core import enums
from core.utils import update_instance

def get_job_stats(user, company_id: Optional[str] = None) -> dict:
    """Return aggregate counts for the Jobs Management dashboard."""
    qs = job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
    companies_count = qs.values("lead").distinct().count()
    total_jobs = qs.count()
    candidates_qs = candidate_selectors.get_candidate_queryset(user=user)
    total_applicants = candidates_qs.count()
    return {
        "companies": companies_count,
        "open_positions": total_jobs,
        "total_applicants": total_applicants,
        "total_jobs": total_jobs,
    }


def _lock_leads_for_client_job_id_allocation(lead: Lead) -> None:
    """
    Row-lock leads that share this client company so concurrent job creates
    serialize allocation of the next client_job_id.
    """
    domain = (lead.company_domain or "").strip()
    if domain:
        qs = Lead.objects.select_for_update().filter(company_domain__iexact=domain).order_by("pk")
    elif (lead.company_name or "").strip():
        qs = Lead.objects.select_for_update().filter(company_name__iexact=lead.company_name.strip()).order_by("pk")
    else:
        qs = Lead.objects.select_for_update().filter(pk=lead.pk).order_by("pk")
    list(qs.values_list("pk", flat=True))


def allocate_client_job_id_for_lead(lead: Lead) -> int:
    """
    Next sequential requisition number for this client company (max existing + 1).
    Respects manually entered IDs so values stay unique across that company scope.
    """
    _lock_leads_for_client_job_id_allocation(lead)
    qs = job_selectors.job_qs_same_client_company(lead=lead)
    current_max = qs.aggregate(m=Max("client_job_id"))["m"]
    candidate = (current_max or 0) + 1
    while qs.filter(client_job_id=candidate).exists():
        candidate += 1
    return candidate


@transaction.atomic
def create_job(validated_data: dict) -> JobDescription:
    lead = validated_data["lead"]
    if validated_data.get("client_job_id") is None:
        validated_data = {**validated_data, "client_job_id": allocate_client_job_id_for_lead(lead)}
    return JobDescription.objects.create(**validated_data)


@transaction.atomic
def update_job(instance: JobDescription, validated_data: dict) -> JobDescription:
    return update_instance(instance, validated_data)


def parse_job_description_upload(uploaded_file) -> dict:
    """Extract best-effort job fields from an uploaded JD document."""
    text = resume_service.extract_resume_text(uploaded_file)
    if not text.strip():
        return {
            "fields": {},
            "warnings": ["No readable text was detected from this job description."],
            "confidence": 0.0,
            "source": {"rules": True, "ai": False},
        }

    fields = _parse_job_fields_from_text(text)
    warnings = []
    if not _has_detected_job_fields(fields):
        warnings.append("No job details were detected from this document.")

    return {
        "fields": fields,
        "warnings": warnings,
        "confidence": _job_parse_confidence(fields),
        "source": {"rules": True, "ai": False},
    }


MAX_JD_TEXT_CHARS = 500_000


def _normalize_pasted_jd_text(raw: str) -> str:
    """Strip basic HTML from rich-text pastes; normalize line endings."""
    if not raw:
        return ""
    s = str(raw).strip()
    if "<" in s and ">" in s:
        s = re.sub(r"<script[^>]*>.*?</script>", "", s, flags=re.DOTALL | re.IGNORECASE)
        s = re.sub(r"<style[^>]*>.*?</style>", "", s, flags=re.DOTALL | re.IGNORECASE)
        s = re.sub(r"<br\s*/?>", "\n", s, flags=re.IGNORECASE)
        s = re.sub(r"</p\s*>", "\n", s, flags=re.IGNORECASE)
        s = re.sub(r"<[^>]+>", " ", s)
        s = html.unescape(s)
    s = s.replace("\r\n", "\n").replace("\r", "\n")
    lines = [" ".join(line.split()) for line in s.split("\n")]
    return "\n".join(lines).strip()


def parse_job_description_text(jd_text: str) -> dict:
    """
    Same rule-based extraction as uploads, but from pasted plain or lightly-normalized HTML text.
    """
    plain = _normalize_pasted_jd_text(jd_text or "")
    if not plain.strip():
        return {
            "fields": {},
            "warnings": ["Paste some job description text to parse."],
            "confidence": 0.0,
            "source": {"rules": True, "ai": False},
        }

    if len(plain) > MAX_JD_TEXT_CHARS:
        plain = plain[:MAX_JD_TEXT_CHARS]

    fields = _parse_job_fields_from_text(plain)
    warnings = []
    if not _has_detected_job_fields(fields):
        warnings.append("No job details were detected from this text.")

    return {
        "fields": fields,
        "warnings": warnings,
        "confidence": _job_parse_confidence(fields),
        "source": {"rules": True, "ai": False},
    }


def best_match_counts(
    *,
    user,
    company_id: Optional[str],
    job_ids: list[int],
) -> dict:
    """
    For each authorized job ID, count candidates that either match build_match_params(job)
    or have an active CandidateJobCorelation row for that job (manual / pipeline links).
    Missing/unauthorized IDs get count 0.
    """
    if not job_ids:
        return {"counts": {}, "meta": {}}

    deduped: list[int] = []
    seen: set[int] = set()
    for jid in job_ids:
        if jid not in seen:
            seen.add(jid)
            deduped.append(jid)

    job_qs = job_selectors.get_job_queryset_for_user(user=user, company_id=company_id)
    base_cand = candidate_selectors.get_candidate_list_queryset(user=user)
    link_map = linked_candidates_by_job(job_ids=deduped)

    counts_out: dict[str, int] = {}
    meta_out: dict[str, dict] = {}

    for jid in deduped:
        job = job_qs.filter(pk=jid).first()
        sid = str(jid)
        if not job:
            counts_out[sid] = 0
            meta_out[sid] = {"applied": []}
            continue
        linked_kw = frozenset(link_map.get(jid, ())) or None
        rule_blob = build_match_params(job)

        n = combined_best_match_queryset(
            base_cand,
            job,
            query_params_after_ordering=None,
            linked_candidate_ids=linked_kw,
        ).count()
        counts_out[sid] = n
        if not match_params_nonempty(rule_blob):
            meta_out[sid] = {"applied": []}
            if n == 0:
                meta_out[sid]["note"] = "No title or experience criteria on job"
        else:
            meta_out[sid] = {"applied": describe_match(job)}

    return {"counts": counts_out, "meta": meta_out}


def _parse_job_fields_from_text(text: str) -> dict:
    normalized_text = text.replace("\r", "\n")
    lines = [line.strip(" \t:-") for line in normalized_text.splitlines() if line.strip()]
    fields: dict = {
        "mandatory_skills": [],
        "optional_skills": [],
        "key_responsibilities": [],
    }

    title = (
        _extract_labeled_value(
            normalized_text,
            [
                "job title",
                "position title",
                "position",
                "role",
                "designation",
            ],
            max_len=100,
        )
        or _infer_title_from_lines(lines)
    )
    if title:
        fields["client_job_designation"] = title
        fields["industry_designation"] = _simplify_designation(title)

    location = _extract_labeled_value(
        normalized_text,
        ["location", "job location", "work location", "place of work"],
        max_len=100,
    )
    if location:
        fields["job_location"] = location

    job_type = _infer_job_type(normalized_text)
    if job_type:
        fields["job_type"] = job_type

    exp_min, exp_max = _extract_experience_range(normalized_text)
    if exp_min is not None:
        fields["experience_min"] = exp_min
    if exp_max is not None:
        fields["experience_max"] = exp_max

    salary_min, salary_max, currency = _extract_salary(normalized_text)
    if salary_min is not None:
        fields["salary_min"] = salary_min
    if salary_max is not None:
        fields["salary_max"] = salary_max
    if currency:
        fields["salary_currency"] = currency

    tags = _extract_tags(normalized_text)
    if tags:
        fields["tags"] = tags

    fields["mandatory_skills"] = _extract_structured_list_section(
        normalized_text,
        [
            "mandatory skills",
            "must have skills",
            "required skills",
            "requirements",
            "technical skills",
            "skills required",
        ],
    )
    fields["optional_skills"] = _extract_structured_list_section(
        normalized_text,
        [
            "optional skills",
            "nice to have",
            "nice-to-have",
            "preferred skills",
            "good to have",
            "preferred qualifications",
        ],
    )
    fields["key_responsibilities"] = _extract_structured_list_section(
        normalized_text,
        [
            "key responsibilities",
            "responsibilities",
            "roles and responsibilities",
            "role responsibilities",
            "what you will do",
        ],
        max_items=12,
        max_len=500,
    )

    return fields


def _extract_labeled_value(text: str, labels: list[str], *, max_len: int) -> str | None:
    for label in labels:
        label_pattern = re.escape(label).replace("\\ ", r"\s+")
        pattern = re.compile(
            rf"(?im)^\s*{label_pattern}\s*[:\-]\s*(.+?)\s*$"
        )
        match = pattern.search(text)
        if match:
            cleaned = _clean_text(match.group(1), max_len=max_len)
            if cleaned:
                return cleaned
    return None


def _infer_title_from_lines(lines: list[str]) -> str | None:
    skip_tokens = {
        "job description",
        "role description",
        "about us",
        "responsibilities",
        "requirements",
        "skills",
    }
    for line in lines[:8]:
        lowered = line.lower()
        if lowered in skip_tokens or len(line) < 3 or len(line) > 100:
            continue
        if any(token in lowered for token in ("engineer", "developer", "manager", "analyst", "designer", "architect", "consultant")):
            return _clean_text(line, max_len=100)
    return None


def _simplify_designation(title: str) -> str:
    cleaned = re.sub(
        r"\b(senior|sr\.?|junior|jr\.?|lead|principal|staff|urgent|hiring)\b",
        "",
        title,
        flags=re.IGNORECASE,
    )
    simplified = _clean_text(cleaned, max_len=100)
    return simplified or title[:100]


def _infer_job_type(text: str) -> str | None:
    lowered = text.lower()
    if re.search(r"\b(part[-\s]?time)\b", lowered):
        return enums.JobTypeChoice.PART_TIME
    if re.search(r"\b(contract|freelance|consultant|consulting)\b", lowered):
        return enums.JobTypeChoice.CONTRACT
    if re.search(r"\b(remote|work from home|wfh)\b", lowered):
        return enums.JobTypeChoice.REMOTE
    if re.search(r"\b(full[-\s]?time|permanent)\b", lowered):
        return enums.JobTypeChoice.FULL_TIME
    return None


def _extract_experience_range(text: str) -> tuple[int | None, int | None]:
    patterns = [
        r"(?i)(?:experience|exp)[^\n\r\d]{0,30}(\d{1,2})\s*(?:\+|to|-|–|—)\s*(\d{1,2})?\s*(?:years?|yrs?)",
        r"(?i)(\d{1,2})\s*(?:\+|to|-|–|—)\s*(\d{1,2})?\s*(?:years?|yrs?)(?:\s+of)?\s+(?:experience|exp)",
    ]
    for pattern in patterns:
        match = re.search(pattern, text)
        if match:
            first = int(match.group(1))
            second = int(match.group(2)) if match.group(2) else None
            return first, second if second is not None else first
    return None, None


def _extract_salary(text: str) -> tuple[int | None, int | None, str | None]:
    currency_match = re.search(r"(?i)\b(INR|USD|EUR|GBP|AED)\b|₹|\$|rs\.?", text)
    currency = None
    if currency_match:
        token = currency_match.group(0).upper()
        currency = "INR" if token in {"₹", "RS", "RS."} else ("USD" if token == "$" else token)

    salary_pattern = re.compile(
        r"(?i)(?:salary|ctc|compensation|package)[^\n\r\d]{0,30}(\d+(?:\.\d+)?)\s*(lpa|lakh|lakhs|k)?(?:\s*(?:to|-|–|—)\s*(\d+(?:\.\d+)?)\s*(lpa|lakh|lakhs|k)?)?"
    )
    match = salary_pattern.search(text)
    if not match:
        return None, None, currency

    shared_unit = match.group(2) or match.group(4)
    first = _salary_number(match.group(1), shared_unit)
    second = _salary_number(match.group(3), match.group(4) or shared_unit) if match.group(3) else None
    return first, second, currency


def _salary_number(raw: str | None, unit: str | None) -> int | None:
    if raw is None:
        return None
    value = float(raw)
    unit_norm = (unit or "").lower()
    if unit_norm in {"lpa", "lakh", "lakhs"}:
        value *= 100000
    elif unit_norm == "k":
        value *= 1000
    return int(value)


def _extract_tags(text: str) -> list[str]:
    tags: list[str] = []
    tag_rules = [
        ("Remote", r"\b(remote|wfh|work from home)\b"),
        ("Contract", r"\b(contract|freelance)\b"),
        ("Urgent", r"\b(urgent|immediate joiner|immediate)\b"),
    ]
    for label, pattern in tag_rules:
        if re.search(pattern, text, flags=re.IGNORECASE):
            tags.append(label)
    return tags


def _extract_structured_list_section(
    text: str,
    headings: list[str],
    *,
    max_items: int = 20,
    max_len: int = 120,
) -> list[str]:
    lines = text.replace("\r", "\n").splitlines()
    heading_patterns = [re.escape(heading).replace("\\ ", r"\s+") for heading in headings]
    heading_re = re.compile(rf"^\s*(?:{'|'.join(heading_patterns)})\s*:?\s*$", re.IGNORECASE)
    stop_re = re.compile(
        r"^\s*(?:job title|position|location|employment type|experience|salary|about us|benefits|"
        r"mandatory skills|must have skills|required skills|requirements|technical skills|skills required|"
        r"optional skills|nice to have|nice-to-have|preferred skills|good to have|preferred qualifications|"
        r"key responsibilities|responsibilities|roles and responsibilities|role responsibilities|what you will do)\s*(?:[:\-].*)?$",
        re.IGNORECASE,
    )

    items: list[str] = []
    in_section = False
    for raw_line in lines:
        line = raw_line.strip()
        if not line:
            if in_section and items:
                break
            continue

        inline = _extract_inline_heading_items(line, headings, max_len=max_len)
        if inline is not None:
            items.extend(inline)
            in_section = True
            continue

        if heading_re.match(line):
            in_section = True
            continue

        if in_section and stop_re.match(line):
            break

        if in_section:
            cleaned = _clean_list_item(line, max_len=max_len)
            if cleaned:
                items.append(cleaned)
            elif items:
                break

        if len(items) >= max_items:
            break

    return _dedupe_preserving_order(items[:max_items])


def _extract_inline_heading_items(line: str, headings: list[str], *, max_len: int) -> list[str] | None:
    for heading in headings:
        heading_pattern = re.escape(heading).replace("\\ ", r"\s+")
        match = re.match(rf"^\s*{heading_pattern}\s*[:\-]\s*(.+)$", line, flags=re.IGNORECASE)
        if match:
            return [
                cleaned
                for part in _split_list_text(match.group(1))
                if (cleaned := _clean_text(part, max_len=max_len))
            ]
    return None


def _clean_list_item(value: str, *, max_len: int) -> str | None:
    cleaned = re.sub(r"^\s*(?:[-*•●◦▪▫]|\d+[\.)])\s*", "", value).strip()
    if not cleaned:
        return None
    if len(cleaned.split()) > 28 and "," in cleaned:
        return None
    return _clean_text(cleaned, max_len=max_len)


def _split_list_text(value: str) -> list[str]:
    return [part.strip() for part in re.split(r",|;|\||/|\s+and\s+", value) if part.strip()]


def _dedupe_preserving_order(items: list[str]) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    for item in items:
        key = item.lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(item)
    return out


def _job_parse_confidence(fields: dict) -> float:
    important = [
        "client_job_designation",
        "industry_designation",
        "job_location",
        "job_type",
        "experience_min",
        "salary_min",
    ]
    score = sum(1 for key in important if fields.get(key)) / len(important)
    return round(min(1.0, score), 2)


def _has_detected_job_fields(fields: dict) -> bool:
    return any(bool(value) for value in fields.values())


def _clean_text(value: str, *, max_len: int) -> str | None:
    cleaned = " ".join(str(value).strip().split())
    if not cleaned:
        return None
    return cleaned[:max_len]
