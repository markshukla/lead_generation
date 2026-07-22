"""Tests for auto-generated nginx routing."""

from __future__ import annotations

import unittest
from pathlib import Path

from generate_nginx_routes import discover_frontend, generate, parse_root_urls


REPO_ROOT = Path(__file__).resolve().parents[2]


class GenerateNginxRoutesTests(unittest.TestCase):
    def test_root_urls_include_benchpool(self) -> None:
        routes = parse_root_urls(REPO_ROOT / "backend" / "config" / "settings" / "urls.py")
        prefixes = {r.url_prefix for r in routes}
        self.assertIn("benchpool", prefixes)
        self.assertNotIn("__debug__", prefixes)

    def test_frontend_detects_nested_candidates(self) -> None:
        pages, nested = discover_frontend(REPO_ROOT)
        self.assertIn("candidates", pages)
        self.assertIn("candidates", nested)
        self.assertIn("benchpool", pages)
        self.assertNotIn("benchpool", nested)

    def test_generated_config_routes_benchpool_api_to_django(self) -> None:
        output = generate(REPO_ROOT, backend_port=8000, frontend_port=3000, upload_mb=12)
        self.assertIn("location ^~ /benchpool/", output)
        self.assertIn("location ^~ /candidates/candidates/", output)
        self.assertIn("location ^~ /jobs/job-descriptions/", output)
        self.assertIn("location = /benchpool {", output)
        self.assertIn("location = /benchpool/ {", output)

    def test_generated_config_backend_only_regex(self) -> None:
        output = generate(REPO_ROOT, backend_port=8000, frontend_port=3000, upload_mb=12)
        self.assertRegex(output, r"location ~ \^/\(admin\|auth\|")
        self.assertIn("emails", output)
        self.assertIn("event\\-calendar", output)

    def test_django_blocks_before_frontend_catchalls(self) -> None:
        output = generate(REPO_ROOT, backend_port=8000, frontend_port=3000, upload_mb=12)
        benchpool_api = output.index("location ^~ /benchpool/")
        benchpool_ui = output.index("location = /benchpool {")
        self.assertLess(benchpool_api, benchpool_ui)

    def test_proxy_headers_escaped_for_deploy_heredoc(self) -> None:
        output = generate(REPO_ROOT, backend_port=8000, frontend_port=3000, upload_mb=12)
        self.assertIn("proxy_set_header Host \\$host;", output)
        self.assertNotIn("proxy_set_header Host $host;", output)

    def test_upload_limits_on_django_blocks(self) -> None:
        output = generate(REPO_ROOT, backend_port=8000, frontend_port=3000, upload_mb=12)
        for api_path in ("/candidates/candidates/", "/benchpool/", "/leads/"):
            start = output.index(f"location ^~ {api_path}")
            block = output[start : start + 400]
            self.assertIn("client_max_body_size 12m;", block)
            self.assertIn("proxy_read_timeout 120s;", block)
            self.assertIn("proxy_send_timeout 120s;", block)

    def test_config_public_covered_by_backend_regex(self) -> None:
        output = generate(REPO_ROOT, backend_port=8000, frontend_port=3000, upload_mb=12)
        self.assertRegex(output, r"location ~ \^/\([^)]*config\|")

    def test_all_expected_backend_only_namespaces(self) -> None:
        output = generate(REPO_ROOT, backend_port=8000, frontend_port=3000, upload_mb=12)
        for ns in (
            "auth",
            "emails",
            "notes",
            "event-calendar",
            "notifications",
            "companies",
            "master",
            "health",
            "docs",
        ):
            self.assertIn(ns.replace("-", r"\-"), output)


if __name__ == "__main__":
    unittest.main()
