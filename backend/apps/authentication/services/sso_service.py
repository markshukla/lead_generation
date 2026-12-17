"""
SSO Handoff & Service User Directory
====================================
Issues short-lived, single-use handoff codes so authenticated and authorized
`lead_generation` users can open `BDMRecruitScrapper` without placing JWTs in URLs.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
import threading

from django.conf import settings
from django.core.cache import cache
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied

from apps.authentication.models import User
from apps.companies import selectors as company_selectors
from apps.companies.choices import PermissionCodename
from apps.companies.models import Company

logger = logging.getLogger(__name__)

_HANDOFF_LOCK = threading.Lock()
_CACHE_PREFIX = "bdm_sso_handoff:"


def _hash_code(code: str) -> str:
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


def _cache_key(code: str) -> str:
    return f"{_CACHE_PREFIX}{_hash_code(code)}"


def verify_service_key(provided_key: str | None) -> None:
    """Validate X-Service-Key in constant time against settings.SERVICE_API_KEY."""
    expected = getattr(settings, "SERVICE_API_KEY", "") or ""
    if not expected:
        raise AuthenticationFailed("SERVICE_API_KEY is not configured on lead_generation.")
    if not provided_key or not hmac.compare_digest(provided_key.encode("utf-8"), expected.encode("utf-8")):
        raise AuthenticationFailed("Invalid or missing X-Service-Key header.")


def _resolve_company_and_authz(*, user: User, company_id_header: str | None) -> tuple[Company, str, list[str]]:
    """
    Resolve active company membership and verify Benchpool authorization.
    Never falls back to arbitrary companies when ambiguous.
    """
    if not user or not user.is_active or getattr(user, "status", "active") != "active":
        raise PermissionDenied("Your account is not active.")

    header_val = (company_id_header or "").strip() or None
    membership = None

    if header_val:
        membership = company_selectors.get_active_membership(user=user, company_id=header_val)
        if membership is None:
            if getattr(user, "is_superuser", False):
                company = Company.objects.filter(pk=header_val, is_active=True).first()
                if company is not None:
                    return company, "superadmin", [code for code, _ in PermissionCodename.choices]
            raise PermissionDenied("You are not an active member of the selected company.")
    else:
        membership = company_selectors.get_single_active_membership(user=user)
        if membership is None:
            raise PermissionDenied("Missing or ambiguous company context (X-Company-Id required).")

    role_name = membership.role.name if membership.role else ""
    perm_codes = sorted(set(membership.role.permissions.values_list("code", flat=True)))

    if getattr(user, "is_superuser", False):
        return membership.company, role_name or "superadmin", sorted(
            set(perm_codes) | {code for code, _ in PermissionCodename.choices}
        )

    if PermissionCodename.BENCHPOOL_ACCESS not in perm_codes:
        raise PermissionDenied("You do not have permission (benchpool.access) to open Benchpool.")

    return membership.company, role_name, perm_codes


def create_sso_handoff(*, user: User, company_id_header: str | None) -> dict:
    """Create a single-use, short-lived SSO handoff code for BDMRecruitScrapper."""
    company, role_name, perm_codes = _resolve_company_and_authz(
        user=user,
        company_id_header=company_id_header,
    )

    code = secrets.token_urlsafe(32)
    ttl = max(15, int(getattr(settings, "SSO_HANDOFF_TTL_SECONDS", 60)))
    full_name = f"{user.first_name or ''} {user.last_name or ''}".strip() or user.email or f"User #{user.pk}"

    payload = {
        "user_id": user.pk,
        "email": user.email,
        "first_name": user.first_name or "",
        "last_name": user.last_name or "",
        "full_name": full_name,
        "company_id": company.pk,
        "company_name": company.name,
        "role": role_name,
        "permissions": perm_codes,
        "is_superuser": bool(user.is_superuser),
    }

    cache.set(_cache_key(code), payload, timeout=ttl)
    bdm_url = getattr(settings, "BDM_FRONTEND_URL", "http://localhost:3001").rstrip("/")
    return {
        "code": code,
        "redirect_url": f"{bdm_url}/sso?code={code}",
        "expires_in": ttl,
    }


def _pop_handoff_payload(code: str) -> dict | None:
    key = _cache_key(code)
    # Use Redis GETDEL atomically when available; lock around get+delete for LocMemCache.
    client = getattr(cache, "_cache", None)
    get_client = getattr(client, "get_client", None)
    if callable(get_client):
        try:
            raw_client = get_client(write=True)
            if hasattr(raw_client, "getdel"):
                raw = raw_client.getdel(cache.make_key(key))
                if raw is None:
                    return None
                return client._serializer.loads(raw)
        except Exception:
            pass

    with _HANDOFF_LOCK:
        payload = cache.get(key)
        if payload is not None:
            cache.delete(key)
        return payload


def exchange_sso_code(*, code: str) -> dict:
    """Atomically redeem a single-use SSO code and re-verify live DB authorization."""
    clean = (code or "").strip()
    if not clean:
        raise AuthenticationFailed("SSO code is required.")

    payload = _pop_handoff_payload(clean)
    if not payload:
        raise AuthenticationFailed("Invalid, expired, or already-used SSO code.")

    user = User.objects.filter(pk=payload.get("user_id"), is_active=True).first()
    if user is None:
        raise PermissionDenied("User account is no longer active.")

    company, role_name, perm_codes = _resolve_company_and_authz(
        user=user,
        company_id_header=str(payload.get("company_id")),
    )
    full_name = f"{user.first_name or ''} {user.last_name or ''}".strip() or user.email or f"User #{user.pk}"
    return {
        "user_id": user.pk,
        "email": user.email,
        "first_name": user.first_name or "",
        "last_name": user.last_name or "",
        "full_name": full_name,
        "company_id": company.pk,
        "company_name": company.name,
        "role": role_name,
        "permissions": perm_codes,
        "is_superuser": bool(user.is_superuser),
    }


def list_service_users(*, company_id: str | None = None) -> list[dict]:
    """Return active users (or active company members) for BDMRecruitScrapper UserController."""
    clean_company = (company_id or "").strip()
    if clean_company:
        members = company_selectors.get_active_members_for_company(company_id=clean_company)
        users = [m.user for m in members if m.user and m.user.is_active]
    else:
        users = list(User.objects.filter(is_active=True).order_by("first_name", "last_name", "email"))

    out = []
    for u in users:
        full_name = f"{u.first_name or ''} {u.last_name or ''}".strip() or u.email or f"User #{u.pk}"
        out.append(
            {
                "id": u.pk,
                "first_name": u.first_name or "",
                "last_name": u.last_name or "",
                "full_name": full_name,
                "email": u.email,
                "designation": u.designation,
            }
        )
    return out
