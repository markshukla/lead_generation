"""
Build ZIP downloads from stored file fields (resumes, documents, etc.).
"""

from __future__ import annotations

import os
import shutil
import tempfile
import zipfile
from typing import Callable, Iterable, TypeVar

from django.http import FileResponse

from core.storage_errors import StorageConfigurationError, is_storage_configuration_error

T = TypeVar("T")


def safe_unique_zip_member_name(
    *,
    source_label: str,
    stored_name: str,
    fallback_ext: str = ".pdf",
    used: set[str],
) -> str:
    """Readable, unique ZIP member name without path separators."""
    raw_name = os.path.basename(stored_name or "file")
    _, ext = os.path.splitext(raw_name)
    ext = ext or fallback_ext
    safe_base = "".join(ch if ch.isalnum() else "_" for ch in str(source_label)).strip("_")
    safe_base = safe_base or "file"
    member_name = f"{safe_base}{ext}"
    counter = 2
    while member_name in used:
        member_name = f"{safe_base}_{counter}{ext}"
        counter += 1
    used.add(member_name)
    return member_name


def build_zip_file_response(
    *,
    records: Iterable[T],
    get_file_field: Callable[[T], object],
    get_source_label: Callable[[T], str],
    zip_filename: str = "download.zip",
    missing_header: str = "The following records had no downloadable file:",
    empty_error_message: str = "No downloadable files for the selected records.",
) -> FileResponse:
    """
    Stream a ZIP attachment built from ``FileField`` values on ``records``.

    Raises ``ValueError`` when no files could be included (caller maps to HTTP 400).
    """
    zip_file = tempfile.SpooledTemporaryFile(max_size=25 * 1024 * 1024)
    used_names: set[str] = set()
    included = 0
    missing: list[str] = []

    with zipfile.ZipFile(zip_file, mode="w", compression=zipfile.ZIP_DEFLATED) as archive:
        for record in records:
            file_field = get_file_field(record)
            if not file_field:
                missing.append(get_source_label(record))
                continue
            try:
                member_name = safe_unique_zip_member_name(
                    source_label=get_source_label(record),
                    stored_name=getattr(file_field, "name", "") or "",
                    used=used_names,
                )
                with file_field.open("rb") as source, archive.open(member_name, "w") as member:
                    shutil.copyfileobj(source, member)
                included += 1
            except Exception as exc:
                if is_storage_configuration_error(exc):
                    raise StorageConfigurationError() from exc
                missing.append(get_source_label(record))

        if missing:
            archive.writestr(
                "missing_files.txt",
                missing_header + "\n" + "\n".join(f"- {name}" for name in missing) + "\n",
            )

    if included == 0:
        zip_file.close()
        raise ValueError(empty_error_message)

    zip_file.seek(0)
    response = FileResponse(zip_file, content_type="application/zip", as_attachment=True)
    response["Content-Disposition"] = f'attachment; filename="{zip_filename}"'
    return response
