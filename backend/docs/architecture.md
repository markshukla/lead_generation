# Architecture

## Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| Framework | Django + Django REST Framework | 4.2 + 3.15 |
| Database | PostgreSQL | via `psycopg2-binary` |
| Auth | SimpleJWT (access + refresh, token blacklisting) | 5.3 |
| File Storage | Local disk / AWS S3 (toggle via `USE_S3` env) | `django-storages` |
| API Docs | drf-spectacular (Swagger + ReDoc) | 0.27 |
| Admin | Jazzmin-themed Django Admin | 3.0 |
| CORS | django-cors-headers | 4.4 |
| Env Config | django-environ (`.env` files per environment) | 0.11 |

## Project Layout

```
lead_generation_backend/
├── config/settings/           # Django settings split by environment
│   ├── base.py                # Shared settings (DB, JWT, REST, CORS, logging)
│   ├── dev.py                 # DEBUG=True, debug-toolbar
│   ├── prod.py                # DEBUG=False, Sentry, HSTS, SSL
│   ├── urls.py                # Root URL router
│   ├── wsgi.py / asgi.py
│
├── core/                      # Shared utilities (no business logic)
│   ├── mixins.py              # PermissionBaseViewSet, OwnerQuerySetMixin, PublicAPIMixin
│   ├── models.py              # TimestampModel, BaseModel (abstract)
│   ├── enums.py               # LeadStatusChoice, CandidateStatus, JobType, etc.
│   ├── validations.py         # CustomValidationError
│   ├── custom_pagination.py   # PageNumberPagination (page + size params)
│   ├── middleware/             # RequestLoggingMiddleware (request_id, JSON logs)
│   ├── file_service.py        # S3 attachment upload
│   ├── s3_helper.py           # Low-level S3 client
│   ├── mail.py                # Email dispatch helpers
│   └── sms.py                 # SMS dispatch helpers
│
├── softdelete/                # Abstract SoftDeleteModel (is_active flag)
│
├── apps/                      # Feature apps — each follows the same internal structure
│   ├── authentication/        # User, Session, OTP, JWT login, SSO, password reset
│   ├── companies/             # Company, CompanyMember, Role, Permission (multi-tenancy)
│   ├── leads/                 # Lead pipeline (New → Contacted → Active → Dormant → Blocked)
│   ├── candidates/            # Candidate lifecycle (New → Screening → Interview → Offer → Hired)
│   ├── jobs/                  # JobDescription linked to leads
│   ├── email_sync/            # Gmail/Outlook bi-directional sync, LinkedIn data ingestion
│   ├── notes/                 # Contextual notes on leads/candidates
│   ├── event_calendar/        # Interview scheduling with recipients and attachments
│   └── notifications/         # In-app + email notification system
│
└── master/                    # Shared lookup endpoints (Google Places, etc.)
```

## App Internal Structure

Every feature app follows a consistent 5-layer pattern:

```
apps/<app_name>/
├── models/          # Django models — database schema, minimal domain logic
├── serializers/     # DRF serializers — validation, serialization, request/response schema
├── services/        # Business logic — workflows, side-effects, @transaction.atomic
├── selectors/       # Database queries — encapsulate ORM lookups, avoid query duplication
├── views/           # Thin ViewSets — orchestrate request/response, delegate to services
├── choices.py       # TextChoices / IntegerChoices for the app
├── urls.py          # DRF router registration
├── admin.py         # Django admin configuration
├── api_descriptions.py  # drf-spectacular schema metadata
└── tests/           # pytest tests (models, views, services, permissions)
```

## Layered Architecture

```
View (Thin — HTTP orchestration only)
  ↓
Serializer (Validation + serialization)
  ↓
Service Layer (Business logic + workflows)
  ↓
Selectors (Database queries — ORM optimization)
  ↓
Models / Database (Schema)
```

| Layer | Responsibility | Does NOT |
|-------|---------------|----------|
| **View** | Handle HTTP, select serializer, call service, return `Response` | Contain business logic, raw ORM queries |
| **Serializer** | Validate input, define request/response schema | Contain business logic, trigger side-effects |
| **Service** | Business rules, `@transaction.atomic`, coordinate models + selectors | Access `request` object, return `Response` |
| **Selector** | Encapsulate ORM queries, `select_related`, `prefetch_related` | Contain business logic |
| **Model** | Define schema, field constraints, minimal domain logic | Contain query logic or HTTP concerns |

## Request Lifecycle

```
Browser / Mobile App
        │
        ▼
┌─────────────────────────────────────────────────────┐
│                  Middleware Chain                     │
│  CorsMiddleware → RequestLogging → Auth              │
│  → CompanyContextMiddleware (resolves X-Company-Id)  │
└───────────────────────┬─────────────────────────────┘
                        ▼
┌─────────────────────────────────────────────────────┐
│               View (ViewSet)                         │
│  1. DRF authentication (JWT — global default)        │
│  2. Permission check (global IsAuthenticated default  │
│     OR HasCompanyPermission for company-scoped views) │
│  3. Select serializer (list / detail / write)        │
│  4. Delegate to service layer for business logic     │
│  5. Return Response                                  │
└───────────────────────┬─────────────────────────────┘
                        ▼
┌─────────────────────────────────────────────────────┐
│              Service Layer                            │
│  - @transaction.atomic for writes                    │
│  - Calls selectors for database queries              │
│  - Business rules, validation, side-effects          │
│  - No HTTP request/response objects                  │
└───────────────────────┬─────────────────────────────┘
                        ▼
┌─────────────────────────────────────────────────────┐
│              Selectors                                │
│  - Encapsulate ORM queries                           │
│  - select_related, prefetch_related, annotate        │
│  - Return QuerySets or model instances               │
└───────────────────────┬─────────────────────────────┘
                        ▼
┌─────────────────────────────────────────────────────┐
│              Database (PostgreSQL)                    │
│  - Soft-delete via is_active flag (SoftDeleteModel)  │
│  - TimestampModel: created_at, updated_at on all     │
│  - Company-scoped data isolation                     │
└─────────────────────────────────────────────────────┘
```

## Global Defaults (base.py)

The following are configured globally in `REST_FRAMEWORK` settings — they apply to **every endpoint** automatically:

| Setting | Value | Effect |
|---------|-------|--------|
| `DEFAULT_AUTHENTICATION_CLASSES` | `JWTAuthentication` | All endpoints authenticate via JWT |
| `DEFAULT_PERMISSION_CLASSES` | `IsAuthenticated` | All endpoints require a valid token by default |
| `DEFAULT_PAGINATION_CLASS` | `PageNumberPagination` | All list endpoints are paginated |
| `PAGE_SIZE` | `10` (via env) | Default items per page |

**Implication:** ViewSets do NOT need to set `permission_classes = [IsAuthenticated]` or `pagination_class` — they inherit from global defaults. Only two cases require explicit permission overrides:

1. **Public endpoints** — use `PublicAPIMixin` to opt out of auth
2. **Company-scoped endpoints** — use `PermissionBaseViewSet` with `permission_basename` to add company-level permission checks on top of the global auth

## Multi-Tenancy Model

Data isolation is enforced at the company level:

1. **CompanyContextMiddleware** — Reads `X-Company-Id` from the request header and attaches `request.company` + `request.company_member` for downstream use.
2. **HasCompanyPermission** — DRF permission class that verifies the user is an active member of the requested company and holds the required permission code (e.g., `lead.read`, `candidate.create`).
3. **PermissionBaseViewSet** — Base ViewSet in `core/mixins.py` that auto-maps CRUD actions to permission codes via `permission_basename`.

```
X-Company-Id: 1 (header)
        │
        ▼
CompanyContextMiddleware → resolves Company + CompanyMember
        │
        ▼
HasCompanyPermission → checks role.permissions contains "lead.read"
        │
        ▼
ViewSet.get_queryset() → filters data by owner/company
```

**Fallback:** If `X-Company-Id` is omitted and the user belongs to exactly one company, it auto-resolves. Otherwise, 403.

## Permission Hierarchy

```
Level 0: Global Default (IsAuthenticated)       ← applied to ALL endpoints automatically
Level 1: PublicAPIMixin                          ← opt-out: removes auth for public endpoints
Level 2: PermissionBaseViewSet (HasCompanyPermission) ← opt-in: adds company-scoped RBAC
```

| ViewSet Type | Permission Source | Example |
|-------------|------------------|---------|
| Standard `ModelViewSet` | Global default (`IsAuthenticated`) | `CandidateViewSet`, `NoteViewSet` |
| `PermissionBaseViewSet` | `HasCompanyPermission` + `permission_basename` | `LeadViewSet` |
| `PublicAPIMixin + ViewSet` | No auth required | Public health check, Swagger docs |

## Authentication

- **JWT** via SimpleJWT — access token (30 min) + refresh token (24 hr)
- **Token rotation** — Refresh tokens are rotated and old ones blacklisted
- **SSO** — Google, Facebook, LinkedIn via provider-specific serializers
- **OTP** — Email and phone OTP for registration and contact updates
- **Session tracking** — `Session` model records login method, device, IP, browser

## URL Map

| Prefix | App | Permission |
|--------|-----|------------|
| `/auth/` | authentication | Mixed (login/register use `PublicAPIMixin`; profile uses global default) |
| `/leads/` | leads | `PermissionBaseViewSet` — company-scoped (`lead.*`) |
| `/candidates/candidates/` | candidates | Global default |
| `/jobs/job-descriptions/` | jobs | Global default |
| `/emails/` | email_sync | Global default (sync actions) |
| `/notes/notes/` | notes | Global default |
| `/event-calendar/calendar-events/` | event_calendar | Global default |
| `/notifications/notifications/` | notifications | Global default |
| `/docs/` | drf-spectacular | `PublicAPIMixin` (Swagger UI) |
| `/redocs/` | drf-spectacular | `PublicAPIMixin` (ReDoc) |
| `/health/` | config | Public (no auth) |
| `/admin/` | Django admin | Session auth |

## Performance Rules

- **select_related** for ForeignKey / OneToOne joins (e.g., `Lead.owner`, `JobDescription.lead`)
- **prefetch_related** for reverse ForeignKey / M2M (e.g., `Candidate.calendar_events`)
- **annotate** for aggregate counts to avoid N+1 (e.g., `calendar_events_count=Count("calendar_events")`)
- **queryset.iterator(chunk_size=500)** + `StreamingHttpResponse` for CSV exports
- **Global pagination** — `PageNumberPagination` with `PAGE_SIZE=10` applied automatically to all list endpoints
