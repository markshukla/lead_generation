"""
Bench Pool Candidate Service
============================
Write operations for bench pool records and resume file lifecycle.
"""

from __future__ import annotations


from django.db import transaction
from apps.benchpool.models import BenchPoolCandidate
from core.storage_errors import StorageConfigurationError, is_storage_configuration_error
from core.utils import update_instance


@transaction.atomic
def create_benchpool_candidate(validated_data: dict, owner=None) -> BenchPoolCandidate:
    if owner and "user" not in validated_data:
        validated_data["user"] = owner
    if validated_data.get("additional_information") is None:
        validated_data["additional_information"] = {}
    instance = BenchPoolCandidate(**validated_data)
    try:
        instance.save()
    except Exception as exc:
        if is_storage_configuration_error(exc):
            raise StorageConfigurationError() from exc
        raise
    return instance


@transaction.atomic
def update_benchpool_candidate(
    instance: BenchPoolCandidate,
    validated_data: dict,
) -> BenchPoolCandidate:
    payload = dict(validated_data)

    if payload.get("additional_information") is None:
        payload["additional_information"] = {}

    file_fields_updated = "resume" in payload or "offer_letter" in payload
    try:
        return update_instance(instance, payload)
    except Exception as exc:
        if file_fields_updated and is_storage_configuration_error(exc):
            raise StorageConfigurationError() from exc
        raise


@transaction.atomic
def delete_benchpool_candidate(instance: BenchPoolCandidate) -> None:
    """Soft delete; preserve files until hard purge (matches Candidate semantics)."""
    instance.delete()


@transaction.atomic
def clear_benchpool_resume(instance: BenchPoolCandidate) -> BenchPoolCandidate:
    """Clear the resume field while preserving the stored file."""
    if instance.resume:
        instance.resume = None
        instance.save(update_fields=["resume", "updated_at"])
    return instance
