#!/usr/bin/env python3
"""
Generate nginx location blocks for split Next.js + Django routing.

Single source of truth:
  - Backend top-level prefixes: backend/config/settings/urls.py
  - Frontend dashboard pages: frontend/src/app/(dashboard)/**/page.tsx

Routing rules (evaluated in output order):
  1. split_nested  — frontend has nested pages under /{prefix}/ (e.g. /jobs/[id])
                       → backend only at /{prefix}/{api_segment}/
                       → remaining /{prefix}/ → Next.js
  2. split_root     — frontend page at /{prefix} only, API under subpaths
                       → exact /{prefix} (+ /{prefix}/) → Next.js
                       → /{prefix}/... → Django
  3. split_api_root — frontend at /{prefix}, API mounted at /{prefix}/ (leads)
                       → exact /{prefix} → Next.js; /{prefix}/... → Django
  4. backend_only   — no frontend page → regex bucket to Django

New Django apps under a fresh prefix are picked up automatically on deploy.
Add a frontend page at /{prefix} only when you need the split_root/split_nested rules.
"""

from __future__ import annotations

import argparse
import re
import sys
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class RootRoute:
    url_prefix: str
    include_module: str | None = None
    is_view: bool = False


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def parse_root_urls(urls_py: Path) -> list[RootRoute]:
    text = _read(urls_py)
    # Ignore debug-only routes not active in production.
    text = re.sub(r"if settings\.DEBUG:.*", "", text, flags=re.DOTALL)
    routes: list[RootRoute] = []
    include_re = re.compile(
        r'path\(\s*"([^"]+)/"\s*,\s*include\(\s*"([^"]+)"',
    )
    view_re = re.compile(
        r'path\(\s*"([^"]+)/"\s*,\s*(?!include)([^,\)]+)',
    )
    for prefix, module in include_re.findall(text):
        routes.append(RootRoute(url_prefix=prefix, include_module=module))
    for match in view_re.finditer(text):
        raw_prefix, _target = match.group(1), match.group(2)
        top = raw_prefix.split("/")[0]
        if any(r.url_prefix == top for r in routes):
            continue
        if top in {"admin", "schema", "docs", "redocs", "health", "config"}:
            routes.append(RootRoute(url_prefix=top, is_view=True))
    return routes


def module_to_urls_path(repo_root: Path, module: str) -> Path | None:
    # apps.candidates.urls → backend/apps/candidates/urls.py
    if not module.startswith("apps.") and module != "master.urls":
        return None
    parts = module.split(".")
    if parts[-1] == "urls":
        parts = parts[:-1]
    if parts[0] == "apps":
        rel = Path("backend") / Path(*parts) / "urls.py"
    elif parts[0] == "master":
        rel = Path("backend") / "master" / "urls.py"
    else:
        return None
    path = repo_root / rel
    return path if path.is_file() else None


def parse_router_segments(urls_py: Path) -> list[str]:
    text = _read(urls_py)
    segments = re.findall(r'router\.register\(\s*r["\']([^"\']*)["\']', text)
    return segments


def discover_frontend(repo_root: Path) -> tuple[set[str], set[str]]:
    """Return (top_level_pages, prefixes_with_nested_pages)."""
    dashboard = repo_root / "frontend" / "src" / "app" / "(dashboard)"
    top_level: set[str] = set()
    nested_prefixes: set[str] = set()
    if not dashboard.is_dir():
        return top_level, nested_prefixes
    for page in dashboard.glob("**/page.tsx"):
        rel_parts = page.relative_to(dashboard).parts
        if len(rel_parts) < 2:
            continue
        prefix = rel_parts[0]
        top_level.add(prefix)
        # More than {prefix}/page.tsx → nested UI route under this prefix.
        if len(rel_parts) > 2:
            nested_prefixes.add(prefix)
    return top_level, nested_prefixes


def django_proxy_block(
    location: str,
    *,
    backend_port: int,
    upload_mb: int,
    use_upload_limits: bool = True,
) -> str:
    lines = [
        f"    location {location} {{",
    ]
    if use_upload_limits:
        lines.extend(
            [
                f"        client_max_body_size {upload_mb}m;",
                "        proxy_read_timeout 120s;",
                "        proxy_send_timeout 120s;",
            ]
        )
    lines.extend(
        [
            f"        proxy_pass http://127.0.0.1:{backend_port};",
            "        proxy_set_header Host \\$host;",
            "        proxy_set_header X-Real-IP \\$remote_addr;",
            "        proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for;",
            "        proxy_set_header X-Forwarded-Proto \\$scheme;",
            "        proxy_redirect off;",
            "    }",
            "",
        ]
    )
    return "\n".join(lines)


def nextjs_proxy_block(location: str, *, frontend_port: int) -> str:
    return "\n".join(
        [
            f"    location {location} {{",
            f"        proxy_pass http://127.0.0.1:{frontend_port};",
            "        proxy_http_version 1.1;",
            "        proxy_set_header Host \\$host;",
            "        proxy_set_header Upgrade \\$http_upgrade;",
            "        proxy_set_header Connection 'upgrade';",
            "        proxy_set_header X-Real-IP \\$remote_addr;",
            "        proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for;",
            "        proxy_set_header X-Forwarded-Proto \\$scheme;",
            "        proxy_redirect off;",
            "    }",
            "",
        ]
    )


def generate(
    repo_root: Path,
    *,
    backend_port: int,
    frontend_port: int,
    upload_mb: int,
) -> str:
    root_urls = parse_root_urls(repo_root / "backend" / "config" / "settings" / "urls.py")
    frontend_pages, nested_frontend = discover_frontend(repo_root)

    backend_only: list[str] = []
    django_blocks: list[str] = []
    frontend_blocks: list[str] = []

    for route in root_urls:
        prefix = route.url_prefix
        has_frontend = prefix in frontend_pages
        has_nested_frontend = prefix in nested_frontend

        segments: list[str] = []
        if route.include_module:
            app_urls = module_to_urls_path(repo_root, route.include_module)
            if app_urls:
                segments = parse_router_segments(app_urls)

        # --- split_nested: /jobs/[id], /candidates/[id]/... ---
        if has_nested_frontend and route.include_module:
            for segment in segments:
                if not segment:
                    continue
                subpath = f"/{prefix}/{segment}/"
                django_blocks.append(f"    # Django API: {subpath}\n")
                django_blocks.append(
                    django_proxy_block(
                        f"^~ {subpath}",
                        backend_port=backend_port,
                        upload_mb=upload_mb,
                    )
                )
            frontend_blocks.append(f"    # Next.js pages: /{prefix}/*\n")
            frontend_blocks.append(nextjs_proxy_block(f"= /{prefix}", frontend_port=frontend_port))
            frontend_blocks.append(nextjs_proxy_block(f"= /{prefix}/", frontend_port=frontend_port))
            frontend_blocks.append(nextjs_proxy_block(f"^~ /{prefix}/", frontend_port=frontend_port))
            continue

        # --- split_api_root: frontend /leads, API at /leads/ ---
        if has_frontend and route.include_module and segments == [""]:
            django_blocks.append(f"    # Django API: /{prefix}/...\n")
            frontend_blocks.append(f"    # Next.js page /{prefix}\n")
            frontend_blocks.append(nextjs_proxy_block(f"= /{prefix}", frontend_port=frontend_port))
            django_blocks.append(
                django_proxy_block(
                    f"^~ /{prefix}/",
                    backend_port=backend_port,
                    upload_mb=upload_mb,
                )
            )
            continue

        # --- split_root: frontend /benchpool, API /benchpool/... ---
        if has_frontend and route.include_module:
            frontend_blocks.append(f"    # Next.js page /{prefix}\n")
            django_blocks.append(f"    # Django API: /{prefix}/...\n")
            frontend_blocks.append(nextjs_proxy_block(f"= /{prefix}", frontend_port=frontend_port))
            frontend_blocks.append(nextjs_proxy_block(f"= /{prefix}/", frontend_port=frontend_port))
            django_blocks.append(
                django_proxy_block(
                    f"^~ /{prefix}/",
                    backend_port=backend_port,
                    upload_mb=upload_mb,
                )
            )
            continue

        backend_only.append(re.escape(prefix))

    for static_prefix in ("admin", "schema", "docs", "redocs", "health", "config"):
        if static_prefix not in backend_only and not any(
            r.url_prefix == static_prefix for r in root_urls
        ):
            backend_only.append(re.escape(static_prefix))

    blocks: list[str] = [
        "    # --- Auto-generated API routes (scripts/deploy/generate_nginx_routes.py) ---\n",
        *django_blocks,
        *frontend_blocks,
    ]

    if backend_only:
        pattern = "|".join(sorted(set(backend_only)))
        blocks.append(
            "    # Django-only namespaces (no conflicting Next.js page at same prefix)\n"
        )
        blocks.append(
            django_proxy_block(
                f"~ ^/({pattern})(/|$)",
                backend_port=backend_port,
                upload_mb=upload_mb,
                use_upload_limits=True,
            )
        )

    blocks.append("    # --- End auto-generated API routes ---\n")
    return "\n".join(blocks)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--repo-root",
        type=Path,
        default=Path(__file__).resolve().parents[2],
    )
    parser.add_argument("--backend-port", type=int, default=8000)
    parser.add_argument("--frontend-port", type=int, default=3000)
    parser.add_argument("--upload-size-mb", type=int, default=12)
    args = parser.parse_args()

    sys.stdout.write(
        generate(
            args.repo_root.resolve(),
            backend_port=args.backend_port,
            frontend_port=args.frontend_port,
            upload_mb=args.upload_size_mb,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
