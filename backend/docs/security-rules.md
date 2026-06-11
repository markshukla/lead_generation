# Security Rules

## Authentication

### JWT Configuration

- **Access token lifetime:** 30 minutes (short-lived, reduces impact of token theft)
- **Refresh token lifetime:** 24 hours
- **Rotation:** Enabled — every refresh issues a new pair and blacklists the old refresh token
- **Blacklisting:** `rest_framework_simplejwt.token_blacklist` is installed and active
- **Algorithm:** HS256 with Django `SECRET_KEY` (rotate via environment variable, never hard-code)

### Global Auth Default

Authentication is enforced **globally** via `base.py`:

```python
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ("rest_framework_simplejwt.authentication.JWTAuthentication",),
    "DEFAULT_PERMISSION_CLASSES": ("rest_framework.permissions.IsAuthenticated",),
}
```

This means:
- **Every endpoint is private by default** — no per-view `permission_classes = [IsAuthenticated]` needed
- **Public endpoints must explicitly opt out** using `PublicAPIMixin` from `core.mixins`
- **NEVER use `permission_classes = [AllowAny]`** — always use `PublicAPIMixin` as a mixin class
- `PublicAPIMixin` sets both `permission_classes = []` and `authentication_classes = []`
- Public access must always be visible in the class inheritance chain

### Token Transport

- Access token sent via `Authorization: Bearer <token>` header — never in URLs or cookies
- Refresh token stored in HTTP-only cookie (preferred) or sent in request body
- Frontend stores tokens in `localStorage` (current implementation) — plan migration to HTTP-only cookies for XSS protection

### Session Tracking

The `Session` model records every login:
- Device type, browser, OS, IP address
- Login method (email, Google SSO, OTP)
- Enables audit trails and "sign out all devices" functionality

## Authorization

### Permission Hierarchy

The project uses a three-tier permission model:

```
Tier 0: Global Default (IsAuthenticated)           ← ALL endpoints, automatic
Tier 1: PublicAPIMixin                              ← opt-out: public endpoints
Tier 2: PermissionBaseViewSet (HasCompanyPermission) ← opt-in: company-scoped RBAC
```

| Scenario | How | Example |
|----------|-----|---------|
| Standard authenticated endpoint | Do nothing — global default applies | `CandidateViewSet`, `NoteViewSet` |
| Public endpoint | Use `PublicAPIMixin` | `LoginView`, `RegisterView`, health check |
| Company-scoped with RBAC | Use `PermissionBaseViewSet` with `permission_basename` | `LeadViewSet` (`lead.read`, `lead.create`, etc.) |

### Multi-Tenant Company Scoping

For company-scoped endpoints, every data request passes through two gates:

1. **CompanyContextMiddleware** — resolves `X-Company-Id` header to `request.company` and `request.company_member`. If the header is missing and the user has multiple companies, the request is rejected with 403.

2. **HasCompanyPermission** — verifies:
   - User is an active member of the requested company (`CompanyMember.is_active=True`)
   - User's role includes the required permission code (e.g., `lead.read`, `candidate.create`)
   - Permission codes are mapped from ViewSet actions via `PermissionBaseViewSet.get_required_permission()`

### Access Rules (from .cursorrules)

| Principle | Implementation |
|-----------|---------------|
| Private by default | `DEFAULT_PERMISSION_CLASSES = IsAuthenticated` — global |
| Public must be explicit | `PublicAPIMixin` removes auth — visible in code |
| Least privilege | Roles grant only the permission codes needed |
| Company isolation | Querysets filter by `owner` or `company` — users never see cross-company data |
| No `AllowAny` anywhere in code | Use `PublicAPIMixin` instead — login, register, OTP, docs are public via mixin |

### Key Rule

**Never add redundant `permission_classes = [IsAuthenticated]`** — the global default already enforces this. Only override permissions when:
- Making an endpoint public → use `PublicAPIMixin` (never raw `AllowAny`)
- Adding company-scoped RBAC → use `PermissionBaseViewSet`
- Optional auth (different behavior for logged-in vs anonymous) → use `AuthenticatedOrAnonymousAPIMixin`

## Input Validation

### Serializer-Level

- All user input passes through DRF serializers before touching the database
- Use `validate_<field>()` for field-level rules (e.g., email format, phone regex)
- Use `validate()` for cross-field rules (e.g., `end_date > start_date`)
- Never trust client-provided IDs for authorization — re-verify ownership in the queryset

### Model-Level

- `models.EmailField` for emails (automatic format validation)
- `PhoneNumberField` for phone numbers (via `django-phonenumber-field`)
- `FileExtensionValidator` on upload fields (restrict to `.pdf`, `.docx`, `.jpg`, `.png`)
- File size validation: `MAX_RESUME_FILE_SIZE_MB` in settings (see `core/upload_limits.py` and `GET /config/public/`)

### Query Parameter Safety

- `SearchFilter` and `DjangoFilterBackend` handle input escaping
- `ordering` fields are explicitly whitelisted via `ordering_fields` — prevents arbitrary column ordering
- Global pagination (`PAGE_SIZE=10`) prevents unbounded result sets

### Input and Output Safety (from .cursorrules)

- Always validate inputs
- Always sanitize outputs
- Never expose sensitive data such as: passwords, API keys, tokens, internal secrets

## Rate Limiting

### Access Rules (from .cursorrules)

Apply rate limiting to sensitive endpoints:
- Login
- Signup
- OTP verification
- Password reset

### Current Configuration (in `base.py`)

```python
REST_FRAMEWORK = {
    # ... existing settings ...
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": "30/minute",
        "user": "120/minute",
        "auth": "5/minute",
    },
}
```

`AuthRateThrottle` (scope `"auth"`, 5 req/min) from `core.throttles` is applied to:
- `/auth/login/` (+ all SSO login views)
- `/auth/register/`
- `/auth/otp/email/`, `/auth/otp/phone/`, `/auth/otp/verify/`
- `/auth/password-reset/send-otp/`

## Data Protection

### Sensitive Fields

Never expose in API responses:
- `password` (excluded from all serializers)
- `otp` / `otp_secret`
- Full `SECRET_KEY`
- Internal IDs of other companies' data
- S3 pre-signed URLs with long expiry

### Soft Delete

All data models inherit `SoftDeleteModel`:
- `DELETE` sets `is_active = False` (never hard-deletes)
- All querysets filter `is_active=True` by default
- Hard deletion only via Django admin or management commands (audit-logged)

### Database

- Use parameterized queries (Django ORM handles this automatically — never use raw SQL with string formatting)
- Encrypt sensitive columns at rest if PII compliance requires it (use `django-encrypted-model-fields`)
- Enable SSL for PostgreSQL connections in production

## Transport Security

### Production Requirements

```python
# config/settings/prod.py
SECURE_SSL_REDIRECT = True
SECURE_HSTS_SECONDS = 31536000          # 1 year
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
```

### CORS

- **Development:** `CORS_ORIGIN_ALLOW_ALL = True` (set in `dev.py` only)
- **Production:** Explicitly whitelist frontend domains in `CORS_ALLOWED_ORIGINS`
- **Custom headers:** `X-Company-Id` is explicitly listed in `CORS_ALLOW_HEADERS`

## Secret Management

### Rules (from .cursorrules)

Never store secrets in code. Use:
- Environment variables
- `.env` files (managed by `django-environ`)
- Secret managers (AWS Secrets Manager, Vault)

`.env` is in `.gitignore` — never committed to version control.

### Key Environment Variables

| Variable | Purpose |
|----------|---------|
| `SECRET_KEY` | Django signing key |
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Redis connection string |
| `AWS_ACCESS_KEY_ID` | S3 uploads |
| `AWS_SECRET_ACCESS_KEY` | S3 uploads |
| `EMAIL_HOST_PASSWORD` | SMTP credentials |
| `GOOGLE_CLIENT_ID` | Google SSO |
| `GOOGLE_CLIENT_SECRET` | Google SSO |
| `AZURE_CLIENT_ID` | Microsoft SSO |
| `LINKEDIN_CLIENT_SECRET` | LinkedIn SSO |

### Hygiene

- Rotate `SECRET_KEY` and database passwords on a schedule
- Remove developer artifacts before merging to main:
  - `token_cache.json`
  - `find_chat_id.py`
  - `test_s3_upload.py`
  - Any file containing hard-coded credentials

## Dependency Security

- Run `pip-audit` in CI to check for known vulnerabilities
- Pin all dependencies in `requirements.txt` with exact versions
- Review changelogs before upgrading major versions
- Avoid unnecessary dependencies in requirements (from `.cursorrules`)
- Remove unused heavy dependencies (e.g., `pandas`/`numpy` if only using `csv` module)

## Observability & Logging

### Structured Logging (from .cursorrules)

The project uses `RequestLoggingMiddleware` with structured JSON logging:
- Every request gets a unique `request_id`
- Logs include: method, path, status, duration, user_id
- File rotation: 50 MB per log file, 7 backups

### Log Important Events

- Authentication failures
- Permission violations
- Background task failures
- Critical system operations

### Production Monitoring

Forward logs to centralized services:
- **Error tracking:** Sentry
- **Metrics:** Prometheus
- **Dashboards:** Grafana

### Alerting

Set alerts for:
- Spike in 401/403 responses (credential stuffing)
- Spike in 429 responses (rate limit hits)
- Any 500 errors (unhandled exceptions)
- Login from unusual IP / location (via Session model data)
