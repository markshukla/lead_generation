"""
Copy S3 objects into Supabase using existing DB ownership and storage logic.

Safety guarantees:
- AWS S3 is treated as read-only.
- No database rows are modified.
- Supabase target keys are derived from existing app storage helpers.
- Files are never guessed or cross-mapped between records.
"""

from __future__ import annotations

import argparse
import hashlib
import mimetypes
import os
import zipfile
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Iterable

from django.apps import apps as django_apps
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import models

from apps.candidates.models import Candidate
from apps.email_sync.models import EmailLog
from apps.jobs.models import JobDescription
from core import s3_helper, supabase_helper


class ReadOnlyS3Client:
    """Expose only read-only S3 operations."""

    _ALLOWED_METHODS = frozenset({"get_paginator", "head_object", "get_object"})

    def __init__(self, client):
        self._client = client

    def __getattr__(self, name):
        if name not in self._ALLOWED_METHODS:
            raise AttributeError(f"S3 client is locked to read-only operations: {name}")
        return getattr(self._client, name)


@dataclass(frozen=True)
class MappingRecord:
    category: str
    owner_model: str
    owner_id: str
    field_name: str
    source_key: str
    relative_key: str
    target_object_key: str

    @property
    def owner_ref(self) -> str:
        return f"{self.owner_model}#{self.owner_id}"

    @property
    def dedupe_key(self) -> tuple[str, str, str, str, str, str]:
        return (
            self.category,
            self.owner_model,
            self.owner_id,
            self.field_name,
            self.source_key,
            self.relative_key,
        )


@dataclass
class S3Object:
    key: str
    listed_size: int


@dataclass
class MigrationRow:
    source_key: str
    source_size: int | None
    category: str | None
    owner_model: str | None
    owner_id: str | None
    field_name: str | None
    relative_key: str | None
    target_object_key: str | None
    mapping_status: str
    detail: str = ""
    copy_result: str = ""

    @property
    def is_mapped(self) -> bool:
        return self.mapping_status == "mapped"

    @property
    def owner_ref(self) -> str:
        if not self.owner_model or not self.owner_id:
            return "-"
        return f"{self.owner_model}#{self.owner_id}"


@dataclass
class MigrationStats:
    total_objects: int = 0
    total_bytes: int = 0
    mapped: int = 0
    unmapped: int = 0
    ambiguous: int = 0
    copied: int = 0
    already_existed: int = 0
    failed: int = 0
    missing: int = 0
    skipped: int = 0
    zip_backed_up: int = 0
    verification_failures: int = 0
    checksum_mismatches: int = 0
    cross_mapped_resumes: int = 0
    cross_mapped_jds: int = 0
    s3_source_modified: int = 0
    prefix_counts: Counter[str] = field(default_factory=Counter)
    prefix_sizes: Counter[str] = field(default_factory=Counter)
    prefix_samples: dict[str, list[str]] = field(default_factory=dict)


class Command(BaseCommand):
    help = "Copy S3 objects to Supabase using DB-backed ownership mapping. Source S3 is read-only."

    def add_arguments(self, parser):
        parser.formatter_class = argparse.RawDescriptionHelpFormatter
        parser.epilog = (
            "Mac runbook:\n"
            "  export DJANGO_ENV_FILE=.env.prod\n"
            "  python manage.py migrate_s3_to_supabase --dry-run\n"
            "  python manage.py migrate_s3_to_supabase --limit 5 "
            "--backup-zip ~/Desktop/backups/s3-test.zip --skip-existing\n"
            "  python manage.py migrate_s3_to_supabase "
            "--backup-zip ~/Desktop/backups/techbeamleadgeneration-$(date +%Y-%m-%d).zip "
            "--skip-existing\n\n"
            "Target mapping is provider-aware:\n"
            "  DB relative path -> supabase_helper.build_object_key(relative_path)\n"
            "  The command never guesses ownership from filenames alone.\n"
        )
        parser.add_argument("--dry-run", action="store_true", help="Inspect mappings and validate access without copying data.")
        parser.add_argument("--limit", type=int, default=0, help="Only process the first N matching S3 objects.")
        parser.add_argument("--prefix", default="", help="Optional S3 prefix to process, e.g. resumes/ or attachments/.")
        parser.add_argument(
            "--skip-existing",
            action="store_true",
            help="Skip verified existing Supabase objects based on the target key.",
        )
        parser.add_argument(
            "--backup-zip",
            default="",
            help="Optional local ZIP path for a copy-only backup (preserves original S3 keys).",
        )

    def handle(self, *args, **options):
        self.stats = MigrationStats()
        self.failures: list[dict[str, str]] = []
        self.dry_run = bool(options["dry_run"])
        self.limit = max(int(options["limit"] or 0), 0)
        self.prefix = str(options["prefix"] or "").strip()
        self.skip_existing = bool(options["skip_existing"])
        self.backup_zip_path = self._resolve_backup_zip_path(options.get("backup_zip") or "")
        self.failure_log_path = self._resolve_failure_log_path()
        self.zip_members_seen: set[str] = set()

        self.source_bucket = self._setting_or_env("AWS_STORAGE_BUCKET_NAME")
        self.source_region = self._setting_or_env("AWS_S3_REGION_NAME")
        self.target_bucket = self._setting_or_env("SUPABASE_STORAGE_BUCKET")

        self._print_execution_banner()
        self._validate_configuration()
        self.s3_client = ReadOnlyS3Client(s3_helper.get_s3_client())
        self._validate_s3_read_access()

        s3_objects = self._collect_s3_objects()
        mapping_records = self._collect_mapping_records()
        rows = self._build_migration_rows(s3_objects, mapping_records)
        self._print_preflight(rows)

        if self.dry_run:
            self._print_report(rows)
            return

        zip_handle = self._open_backup_zip()
        try:
            for row in rows:
                if not row.is_mapped:
                    continue
                self._copy_one_row(row=row, zip_handle=zip_handle)
        finally:
            if zip_handle is not None:
                zip_handle.close()

        self._write_failure_log()
        self._print_report(rows)

        if self._has_blocking_issues():
            raise CommandError("Migration completed with failures. Inspect the report and failure log.")

    def _setting_or_env(self, name: str, default: str = "") -> str:
        value = getattr(settings, name, None)
        if value not in (None, ""):
            return str(value)
        return str(os.environ.get(name, default) or "")

    def _resolve_backup_zip_path(self, value: str) -> Path | None:
        raw = str(value or "").strip()
        if not raw:
            return None
        return Path(os.path.expanduser(raw)).resolve()

    def _resolve_failure_log_path(self) -> Path | None:
        if self.dry_run:
            return None
        if self.backup_zip_path is not None:
            return Path(f"{self.backup_zip_path}.failures.log")
        return Path.cwd() / "migrate_s3_to_supabase.failures.log"

    def _print_execution_banner(self) -> None:
        lines = [
            "SOURCE:",
            f"AWS S3 bucket = {self.source_bucket or '<missing>'}",
            "",
            "TARGET:",
            f"Supabase bucket = {self.target_bucket or '<missing>'}",
            "",
            "MODE:",
            "READ ONLY S3 -> COPY -> Supabase",
            "READ ONLY S3 -> COPY -> Local ZIP",
            "",
            "S3 DELETE = 0",
            "S3 MOVE = 0",
            "S3 RENAME = 0",
            "S3 OVERWRITE = 0",
            "S3 MODIFICATION = 0",
        ]
        for line in lines:
            self.stdout.write(line)

    def _validate_configuration(self) -> None:
        if not self.source_bucket:
            raise CommandError("Missing AWS_STORAGE_BUCKET_NAME in environment/settings.")
        if not self.source_region:
            raise CommandError("Missing AWS_S3_REGION_NAME in environment/settings.")
        try:
            s3_helper.validate_s3_config()
        except Exception as exc:
            raise CommandError(f"S3 configuration is invalid: {exc}") from exc
        try:
            supabase_helper.validate_supabase_config()
        except Exception as exc:
            raise CommandError(f"Supabase configuration is invalid: {exc}") from exc

    def _iter_s3_objects(self) -> Iterable[tuple[str, int]]:
        paginator = self.s3_client.get_paginator("list_objects_v2")
        params = {"Bucket": self.source_bucket}
        if self.prefix:
            params["Prefix"] = self.prefix

        processed = 0
        for page in paginator.paginate(**params):
            for entry in page.get("Contents", []):
                key = str(entry.get("Key") or "")
                size = int(entry.get("Size") or 0)
                yield key, size
                processed += 1
                if self.limit and processed >= self.limit:
                    return

    def _validate_s3_read_access(self) -> None:
        paginator = self.s3_client.get_paginator("list_objects_v2")
        first_page = next(iter(paginator.paginate(Bucket=self.source_bucket, Prefix=self.prefix or "")), {})
        contents = first_page.get("Contents", [])
        self.stdout.write("Validated S3 ListBucket access.")
        if not contents:
            self.stdout.write("S3 bucket is empty for the selected prefix; HeadObject/GetObject preflight skipped.")
            return

        sample_key = ""
        for entry in contents:
            key = str(entry.get("Key") or "")
            if key and not key.endswith("/"):
                sample_key = key
                break
        if not sample_key:
            self.stdout.write("Only folder markers were returned during preflight.")
            return

        self.s3_client.head_object(Bucket=self.source_bucket, Key=sample_key)
        body = self.s3_client.get_object(Bucket=self.source_bucket, Key=sample_key)["Body"]
        if hasattr(body, "read"):
            body.read(1)
        self.stdout.write(f"Validated S3 HeadObject/GetObject access with sample key: {sample_key}")
        self.stdout.write("AWS delete/write permissions were not requested or exercised; command uses list/head/get only.")

    def _top_level_prefix(self, key: str) -> str:
        stripped = key.lstrip("/")
        if not stripped:
            return "(root)"
        return stripped.split("/", 1)[0]

    def _track_object(self, key: str, listed_size: int) -> None:
        self.stats.total_objects += 1
        self.stats.total_bytes += listed_size
        prefix = self._top_level_prefix(key)
        self.stats.prefix_counts[prefix] += 1
        self.stats.prefix_sizes[prefix] += listed_size
        samples = self.stats.prefix_samples.setdefault(prefix, [])
        if key and len(samples) < 3:
            samples.append(key)

    def _collect_s3_objects(self) -> list[S3Object]:
        objects: list[S3Object] = []
        for key, size in self._iter_s3_objects():
            self._track_object(key, size)
            objects.append(S3Object(key=key, listed_size=size))
        return objects

    def _category_for_field(self, model, field_name: str) -> str:
        label = model._meta.label_lower
        overrides = {
            ("candidates.candidate", "resume"): "candidate_resume",
            ("candidates.candidate", "offer_letter"): "candidate_offer_letter",
            ("jobs.jobdescription", "jd_description"): "job_jd",
            ("benchpool.benchpoolcandidate", "resume"): "benchpool_resume",
            ("benchpool.benchpoolcandidate", "offer_letter"): "benchpool_offer_letter",
            ("email_sync.bulkemailcustomattachment", "file"): "bulk_email_attachment",
            ("whatsapp.whatsappmessage", "attachment"): "whatsapp_attachment",
            ("authentication.user", "profile_picture"): "profile_picture",
            ("authentication.user", "cover_picture"): "cover_picture",
        }
        return overrides.get((label, field_name), f"{model._meta.model_name}_{field_name}")

    def _normalize_relative_key(self, raw_value) -> str | None:
        return (
            supabase_helper.extract_storage_key(raw_value)
            or s3_helper.extract_s3_key(raw_value)
            or None
        )

    def _normalize_source_key(self, raw_value) -> str | None:
        relative_key = self._normalize_relative_key(raw_value)
        if not relative_key:
            return None
        return s3_helper.extract_s3_key(relative_key) or relative_key

    def _collect_mapping_records(self) -> list[MappingRecord]:
        records: list[MappingRecord] = []
        seen: set[tuple[str, str, str, str, str, str]] = set()

        for model in django_apps.get_models():
            file_fields = [
                field for field in model._meta.concrete_fields
                if isinstance(field, models.FileField)
            ]
            if not file_fields:
                continue
            for field in file_fields:
                queryset = (
                    model._base_manager.exclude(**{field.name: ""})
                    .exclude(**{f"{field.name}__isnull": True})
                    .values_list("pk", field.name)
                )
                for owner_id, raw_value in queryset.iterator():
                    relative_key = self._normalize_relative_key(raw_value)
                    source_key = self._normalize_source_key(raw_value)
                    if not relative_key or not source_key:
                        continue
                    record = MappingRecord(
                        category=self._category_for_field(model, field.name),
                        owner_model=model._meta.label,
                        owner_id=str(owner_id),
                        field_name=field.name,
                        source_key=source_key,
                        relative_key=relative_key,
                        target_object_key=supabase_helper.build_object_key(relative_key),
                    )
                    if record.dedupe_key in seen:
                        continue
                    seen.add(record.dedupe_key)
                    records.append(record)

        for owner_id, attachments in EmailLog.objects.exclude(attachments=[]).values_list("pk", "attachments").iterator():
            for idx, attachment in enumerate(attachments or []):
                if not isinstance(attachment, dict):
                    continue
                raw_value = attachment.get("stored_path")
                if not raw_value:
                    continue
                relative_key = self._normalize_relative_key(raw_value)
                source_key = self._normalize_source_key(raw_value)
                if not relative_key or not source_key:
                    continue
                attachment_id = str(attachment.get("id") or idx)
                record = MappingRecord(
                    category="email_attachment",
                    owner_model="email_sync.EmailLog",
                    owner_id=str(owner_id),
                    field_name=f"attachments[{attachment_id}]",
                    source_key=source_key,
                    relative_key=relative_key,
                    target_object_key=supabase_helper.build_object_key(relative_key),
                )
                if record.dedupe_key in seen:
                    continue
                seen.add(record.dedupe_key)
                records.append(record)

        return records

    def _filter_mapping_records(self, records: list[MappingRecord]) -> list[MappingRecord]:
        if not self.prefix:
            return records
        return [record for record in records if record.source_key.startswith(self.prefix)]

    def _build_migration_rows(
        self,
        s3_objects: list[S3Object],
        mapping_records: list[MappingRecord],
    ) -> list[MigrationRow]:
        rows: list[MigrationRow] = []
        filtered_records = self._filter_mapping_records(mapping_records)
        mapping_index: dict[str, list[MappingRecord]] = defaultdict(list)
        for record in filtered_records:
            mapping_index[record.source_key].append(record)

        seen_source_keys: set[str] = set()
        for source_obj in s3_objects:
            key = s3_helper.extract_s3_key(source_obj.key) or source_obj.key
            seen_source_keys.add(key)
            if source_obj.key.endswith("/"):
                self.stats.skipped += 1
                rows.append(
                    MigrationRow(
                        source_key=source_obj.key,
                        source_size=source_obj.listed_size,
                        category=None,
                        owner_model=None,
                        owner_id=None,
                        field_name=None,
                        relative_key=None,
                        target_object_key=None,
                        mapping_status="skipped_folder",
                        detail="Folder marker.",
                    )
                )
                continue

            matches = mapping_index.get(key, [])
            if not matches:
                self.stats.unmapped += 1
                rows.append(
                    MigrationRow(
                        source_key=source_obj.key,
                        source_size=source_obj.listed_size,
                        category=None,
                        owner_model=None,
                        owner_id=None,
                        field_name=None,
                        relative_key=None,
                        target_object_key=None,
                        mapping_status="unmapped",
                        detail="No DB/application owner found for this S3 key.",
                    )
                )
                continue

            if len(matches) > 1:
                self.stats.ambiguous += 1
                if any(match.category == "candidate_resume" for match in matches):
                    self.stats.cross_mapped_resumes += 1
                if any(match.category == "job_jd" for match in matches):
                    self.stats.cross_mapped_jds += 1
                rows.append(
                    MigrationRow(
                        source_key=source_obj.key,
                        source_size=source_obj.listed_size,
                        category=matches[0].category,
                        owner_model=None,
                        owner_id=None,
                        field_name=None,
                        relative_key=None,
                        target_object_key=None,
                        mapping_status="ambiguous",
                        detail="; ".join(
                            f"{match.owner_ref}.{match.field_name}" for match in matches
                        ),
                    )
                )
                continue

            match = matches[0]
            self.stats.mapped += 1
            rows.append(
                MigrationRow(
                    source_key=source_obj.key,
                    source_size=source_obj.listed_size,
                    category=match.category,
                    owner_model=match.owner_model,
                    owner_id=match.owner_id,
                    field_name=match.field_name,
                    relative_key=match.relative_key,
                    target_object_key=match.target_object_key,
                    mapping_status="mapped",
                    detail="Deterministic DB-backed mapping.",
                )
            )

        for record in filtered_records:
            if record.source_key in seen_source_keys:
                continue
            self.stats.missing += 1
            rows.append(
                MigrationRow(
                    source_key=record.source_key,
                    source_size=None,
                    category=record.category,
                    owner_model=record.owner_model,
                    owner_id=record.owner_id,
                    field_name=record.field_name,
                    relative_key=record.relative_key,
                    target_object_key=record.target_object_key,
                    mapping_status="source-missing-db-ref",
                    detail="DB/app points to a source key that is missing in S3.",
                )
            )

        return rows

    def _print_preflight(self, rows: list[MigrationRow]) -> None:
        self.stdout.write("Mapping preflight")
        self.stdout.write("Source S3 key -> DB record -> FileField name -> target Supabase key -> object size -> mapping status")
        for row in rows:
            self.stdout.write(
                "  - "
                f"{row.source_key or '-'} -> "
                f"{row.owner_ref} -> "
                f"{row.field_name or '-'} -> "
                f"{row.target_object_key or '-'} -> "
                f"{row.source_size if row.source_size is not None else '-'} -> "
                f"{row.mapping_status}"
            )
            if row.detail:
                self.stdout.write(f"    note: {row.detail}")

    def _open_backup_zip(self) -> zipfile.ZipFile | None:
        if self.dry_run or self.backup_zip_path is None:
            return None

        self.backup_zip_path.parent.mkdir(parents=True, exist_ok=True)
        mode = "a" if self.backup_zip_path.exists() else "w"
        zip_handle = zipfile.ZipFile(self.backup_zip_path, mode=mode, compression=zipfile.ZIP_DEFLATED)
        self.zip_members_seen = set(zip_handle.namelist())
        return zip_handle

    def _head_source_object(self, key: str) -> dict:
        return self.s3_client.head_object(Bucket=self.source_bucket, Key=key)

    def _get_source_object_bytes(self, key: str) -> bytes:
        response = self.s3_client.get_object(Bucket=self.source_bucket, Key=key)
        body = response["Body"]
        return body.read() if hasattr(body, "read") else bytes(body)

    def _zip_object(self, zip_handle: zipfile.ZipFile | None, key: str, data: bytes) -> None:
        if zip_handle is None:
            return
        if key in self.zip_members_seen:
            return
        zip_handle.writestr(key, data)
        self.zip_members_seen.add(key)
        self.stats.zip_backed_up += 1

    def _record_failure(
        self,
        *,
        row: MigrationRow,
        stage: str,
        error: Exception | str,
    ) -> None:
        self.stats.failed += 1
        row.copy_result = "failed"
        self.failures.append(
            {
                "timestamp": datetime.now(UTC).isoformat(),
                "stage": stage,
                "category": row.category or "",
                "owner_model": row.owner_model or "",
                "owner_id": row.owner_id or "",
                "field_name": row.field_name or "",
                "s3_key": row.source_key,
                "target_key": row.target_object_key or "",
                "error": str(error),
            }
        )

    def _sha256_hex(self, data: bytes) -> str:
        return hashlib.sha256(data).hexdigest()

    def _verify_target(self, row: MigrationRow, source_bytes: bytes, source_size: int) -> None:
        relative_key = row.relative_key or ""
        if not supabase_helper.storage_file_exists(relative_key):
            raise ValueError("Uploaded object not found in Supabase.")
        target_size = supabase_helper.get_file_size(relative_key)
        if target_size is not None and int(target_size) != int(source_size):
            raise ValueError(f"Size mismatch (source={source_size}, supabase={target_size})")
        try:
            target_bytes = supabase_helper.download_file(relative_key)
        except Exception as exc:
            raise ValueError(f"Failed to download target object for checksum verification: {exc}") from exc
        if self._sha256_hex(target_bytes) != self._sha256_hex(source_bytes):
            self.stats.checksum_mismatches += 1
            raise ValueError("Checksum mismatch between source S3 object and Supabase object.")

    def _copy_one_row(self, *, row: MigrationRow, zip_handle: zipfile.ZipFile | None) -> None:
        try:
            source_meta = self._head_source_object(row.source_key)
        except Exception as exc:
            self.stats.missing += 1
            self._record_failure(row=row, stage="s3_head", error=exc)
            return

        source_size = int(source_meta.get("ContentLength") or row.source_size or 0)
        source_content_type = (
            source_meta.get("ContentType")
            or mimetypes.guess_type(row.source_key)[0]
            or "application/octet-stream"
        )

        try:
            file_bytes = self._get_source_object_bytes(row.source_key)
        except Exception as exc:
            self.stats.missing += 1
            self._record_failure(row=row, stage="s3_get", error=exc)
            return

        try:
            self._zip_object(zip_handle, row.source_key, file_bytes)
        except Exception as exc:
            self._record_failure(row=row, stage="zip_backup", error=exc)
            return

        target_exists = False
        try:
            target_exists = supabase_helper.storage_file_exists(row.relative_key or "")
        except Exception as exc:
            self._record_failure(row=row, stage="supabase_exists_precheck", error=exc)
            return

        if target_exists:
            try:
                self._verify_target(row, file_bytes, source_size)
            except Exception as exc:
                self.stats.verification_failures += 1
                self._record_failure(row=row, stage="supabase_existing_verify", error=exc)
                return
            row.copy_result = "already_existed"
            self.stats.already_existed += 1
            return

        try:
            supabase_helper.upload_bytes(
                file_bytes,
                row.relative_key or "",
                content_type=source_content_type,
                upsert=False,
            )
        except Exception as exc:
            self._record_failure(row=row, stage="supabase_upload", error=exc)
            return

        try:
            self._verify_target(row, file_bytes, source_size)
        except Exception as exc:
            self.stats.verification_failures += 1
            self._record_failure(row=row, stage="supabase_verify", error=exc)
            return

        row.copy_result = "uploaded"
        self.stats.copied += 1

    def _write_failure_log(self) -> None:
        if not self.failures or self.failure_log_path is None:
            return
        self.failure_log_path.parent.mkdir(parents=True, exist_ok=True)
        with self.failure_log_path.open("w", encoding="utf-8") as handle:
            for failure in self.failures:
                handle.write(
                    "\t".join(
                        [
                            failure["timestamp"],
                            failure["stage"],
                            failure["category"],
                            failure["owner_model"],
                            failure["owner_id"],
                            failure["field_name"],
                            failure["s3_key"],
                            failure["target_key"],
                            failure["error"],
                        ]
                    )
                    + "\n"
                )

    def _print_dry_run_prefix_summary(self) -> None:
        self.stdout.write("")
        self.stdout.write("Dry-run prefix summary:")
        for prefix in sorted(self.stats.prefix_counts.keys()):
            self.stdout.write(
                f"  {prefix}: count={self.stats.prefix_counts[prefix]} size_bytes={self.stats.prefix_sizes[prefix]}"
            )
            for key in self.stats.prefix_samples.get(prefix, []):
                self.stdout.write(f"    sample: {key}")

    def _count_rows(self, rows: list[MigrationRow], *, category: str, status: str) -> int:
        return sum(1 for row in rows if row.category == category and row.mapping_status == status)

    def _count_results(self, rows: list[MigrationRow], *, category: str, copy_results: set[str]) -> int:
        return sum(1 for row in rows if row.category == category and row.copy_result in copy_results)

    def _print_validation_summary(self, rows: list[MigrationRow]) -> None:
        total_candidates = Candidate.objects.count()
        candidates_with_resumes = Candidate.objects.exclude(resume="").exclude(resume__isnull=True).count()
        total_jobs = JobDescription.objects.count()
        jobs_with_jds = JobDescription.objects.exclude(jd_description="").exclude(jd_description__isnull=True).count()

        self.stdout.write("")
        self.stdout.write("Validation report")
        self.stdout.write(f"Total candidates: {total_candidates}")
        self.stdout.write(f"Candidates with resumes: {candidates_with_resumes}")
        self.stdout.write(
            "Resumes successfully copied: "
            f"{self._count_results(rows, category='candidate_resume', copy_results={'uploaded', 'already_existed'})}"
        )
        self.stdout.write(f"Missing resumes: {self._count_rows(rows, category='candidate_resume', status='source-missing-db-ref')}")
        self.stdout.write(f"Unmapped resumes: {self._count_rows(rows, category='candidate_resume', status='unmapped')}")
        self.stdout.write(f"Wrong/cross-mapped resumes: {self.stats.cross_mapped_resumes}")
        self.stdout.write(f"Total jobs/JDs: {total_jobs}")
        self.stdout.write(f"Jobs/JDs with documents: {jobs_with_jds}")
        self.stdout.write(
            "JDs successfully copied: "
            f"{self._count_results(rows, category='job_jd', copy_results={'uploaded', 'already_existed'})}"
        )
        self.stdout.write(f"Missing JDs: {self._count_rows(rows, category='job_jd', status='source-missing-db-ref')}")
        self.stdout.write(f"Unmapped JDs: {self._count_rows(rows, category='job_jd', status='unmapped')}")
        self.stdout.write(f"Wrong/cross-mapped JDs: {self.stats.cross_mapped_jds}")
        self.stdout.write(f"Source object count: {self.stats.total_objects}")
        self.stdout.write(f"Destination object count: {self.stats.copied + self.stats.already_existed}")
        self.stdout.write(f"Failed copies: {self.stats.failed}")
        self.stdout.write(f"Hash/checksum mismatches: {self.stats.checksum_mismatches}")

    def _print_report(self, rows: list[MigrationRow]) -> None:
        if self.dry_run:
            self._print_dry_run_prefix_summary()
        self.stdout.write("")
        self.stdout.write("Migration report")
        self.stdout.write(f"Total S3 objects: {self.stats.total_objects}")
        self.stdout.write(f"Total size: {self.stats.total_bytes}")
        self.stdout.write(f"Mapped: {self.stats.mapped}")
        self.stdout.write(f"Unmapped: {self.stats.unmapped}")
        self.stdout.write(f"Ambiguous: {self.stats.ambiguous}")
        self.stdout.write(f"Uploaded: {self.stats.copied}")
        self.stdout.write(f"Already existed: {self.stats.already_existed}")
        self.stdout.write(f"Failed: {self.stats.failed}")
        self.stdout.write(f"Missing: {self.stats.missing}")
        self.stdout.write(f"Skipped: {self.stats.skipped}")
        self.stdout.write(f"ZIP backed up: {self.stats.zip_backed_up}")
        self.stdout.write(f"Verification failures: {self.stats.verification_failures}")
        self.stdout.write(f"Checksum mismatches: {self.stats.checksum_mismatches}")
        self.stdout.write(f"S3 source modified = {self.stats.s3_source_modified}")
        self.stdout.write("S3 source objects were not deleted, renamed, moved, overwritten, or modified.")
        self.stdout.write(f"Cross-mapped resumes: {self.stats.cross_mapped_resumes}")
        self.stdout.write(f"Cross-mapped JDs: {self.stats.cross_mapped_jds}")
        if self.failure_log_path is not None and self.failures:
            self.stdout.write(f"Failure log: {self.failure_log_path}")
        self._print_validation_summary(rows)

    def _has_blocking_issues(self) -> bool:
        return any(
            (
                self.stats.unmapped,
                self.stats.ambiguous,
                self.stats.failed,
                self.stats.missing,
                self.stats.verification_failures,
                self.stats.checksum_mismatches,
                self.stats.cross_mapped_resumes,
                self.stats.cross_mapped_jds,
            )
        )
