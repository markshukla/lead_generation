"""
core/utils.py
=============
Shared utility functions used across multiple apps.
"""

from typing import Any, Callable, Iterable, TypeVar

from django.db import models

T = TypeVar("T", bound=models.Model)


def update_instance(instance: T, validated_data: dict) -> T:
    """Apply validated_data fields to a model instance and save."""
    for field, value in validated_data.items():
        setattr(instance, field, value)
    instance.save()
    return instance


def dedupe_by_id(items: Iterable | None) -> list:
    """Remove duplicates from a list of objects by their .id attribute."""
    seen: set[int] = set()
    result = []
    for item in items or []:
        if not item or item.id in seen:
            continue
        seen.add(item.id)
        result.append(item)
    return result
