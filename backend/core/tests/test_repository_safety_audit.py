from __future__ import annotations

import re
from pathlib import Path

from django.test import SimpleTestCase


BACKEND_ROOT = Path(__file__).resolve().parents[2]


class RepositorySafetyAuditTests(SimpleTestCase):
    def _iter_app_source_files(self):
        for path in BACKEND_ROOT.rglob("*.py"):
            relative = path.relative_to(BACKEND_ROOT).as_posix()
            parts = set(path.parts)
            if "tests" in parts or relative.endswith("_test.py") or "/tests_" in relative:
                continue
            if "migrations" in parts:
                continue
            yield path, relative

    def test_no_unapproved_storage_delete_calls_in_application_code(self):
        forbidden_patterns = [
            re.compile(r"\.delete\(save=False\)"),
            re.compile(r"default_storage\.delete\("),
            re.compile(r"supabase_helper\.delete_file\("),
            re.compile(r"file_field\.storage\.delete\("),
            re.compile(r"_storage_bucket\(\)\.remove\("),
        ]

        violations: list[str] = []
        for path, relative in self._iter_app_source_files():
            content = path.read_text()
            for pattern in forbidden_patterns:
                if pattern.search(content):
                    violations.append(f"{relative}: {pattern.pattern}")

        self.assertEqual(violations, [], "\n".join(violations))

    def test_no_application_code_invokes_model_hard_delete(self):
        violations: list[str] = []
        for path, relative in self._iter_app_source_files():
            if relative == "softdelete/models.py":
                continue
            content = path.read_text()
            if ".hard_delete(" in content:
                violations.append(relative)

        self.assertEqual(violations, [], "\n".join(violations))

    def test_no_runtime_raw_sql_delete_statements_outside_migrations(self):
        violations: list[str] = []
        for path, relative in self._iter_app_source_files():
            content = path.read_text()
            if re.search(r"DELETE\s+FROM", content, flags=re.IGNORECASE):
                violations.append(relative)

        self.assertEqual(violations, [], "\n".join(violations))
