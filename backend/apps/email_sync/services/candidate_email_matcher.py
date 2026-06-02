"""
Bulk candidate ↔ email identity matching at sync time.
"""

from __future__ import annotations

import logging
from typing import Any, Iterable

from django.conf import settings

from apps.candidates.models import Candidate
from apps.email_sync.constants import (
    CANDIDATE_IDENTITY_ORM_FIELDS,
    DEFAULT_LINKEDIN_EMAIL_JSON_KEYS,
)
from apps.email_sync.utils.email_identity import normalize_email

logger = logging.getLogger(__name__)


def _linkedin_json_email_keys() -> tuple[str, ...]:
    keys = getattr(settings, "CANDIDATE_MATCH_LINKEDIN_JSON_EMAIL_KEYS", None)
    if keys:
        return tuple(str(k).strip() for k in keys if str(k).strip())
    return DEFAULT_LINKEDIN_EMAIL_JSON_KEYS


def _emails_from_json_value(value: Any, keys: tuple[str, ...], found: list[str]) -> None:
    if isinstance(value, dict):
        for key in keys:
            if key in value:
                norm = normalize_email(str(value[key]))
                if norm:
                    found.append(norm)
        for child in value.values():
            _emails_from_json_value(child, keys, found)
    elif isinstance(value, list):
        for item in value:
            _emails_from_json_value(item, keys, found)


class CandidateEmailMatcher:
    """In-memory email → candidate map built once per sync run."""

    def __init__(self) -> None:
        self._email_to_candidate: dict[str, Candidate] = {}

    def load_index(self, *, user=None) -> None:
        self._email_to_candidate.clear()
        qs = Candidate.objects.filter(is_active=True).select_related("linkedin_raw_data")
        if user is not None:
            qs = qs.filter(user=user)

        json_keys = _linkedin_json_email_keys()
        duplicates: list[tuple[str, int, int]] = []

        for candidate in qs.iterator(chunk_size=200):
            collected: list[str] = []
            for field_name in CANDIDATE_IDENTITY_ORM_FIELDS:
                if field_name == "primary_email":
                    norm = normalize_email(candidate.primary_email)
                    if norm:
                        collected.append(norm)
                elif field_name == "secondary_emails":
                    for raw in candidate.secondary_emails or []:
                        norm = normalize_email(raw)
                        if norm:
                            collected.append(norm)

            raw_data = getattr(candidate, "linkedin_raw_data", None)
            if raw_data and raw_data.data:
                _emails_from_json_value(raw_data.data, json_keys, collected)

            for email in collected:
                existing = self._email_to_candidate.get(email)
                if existing and existing.pk != candidate.pk:
                    duplicates.append((email, existing.pk, candidate.pk))
                    continue
                if not existing:
                    self._email_to_candidate[email] = candidate

        if duplicates:
            logger.warning(
                "Duplicate candidate emails in identity index (first wins): %s",
                duplicates[:5],
            )

    def match_candidate(self, participant_emails: Iterable[str]) -> Candidate | None:
        for raw in participant_emails:
            norm = normalize_email(raw) if "@" in str(raw) else raw
            if not norm:
                continue
            hit = self._email_to_candidate.get(norm)
            if hit:
                return hit
        return None
