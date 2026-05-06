# API Design

## Conventions

### URL Structure

```
/{app-prefix}/{resource-name}/              → list / create
/{app-prefix}/{resource-name}/{id}/         → retrieve / update / destroy
/{app-prefix}/{resource-name}/{id}/{action}/→ custom actions
```

| Rule | Example |
|------|---------|
| Plural nouns for collections | `/leads/`, `/candidates/candidates/` |
| Kebab-case for multi-word resources | `/jobs/job-descriptions/`, `/event-calendar/calendar-events/` |
| No verbs in URLs (actions use HTTP methods) | `POST /leads/` not `POST /leads/create/` |
| Custom actions as sub-routes | `POST /emails/email-logs/{id}/sync_gmail_inbox/` |

### HTTP Methods

| Method | Semantics | Idempotent |
|--------|-----------|------------|
| GET | Retrieve data | Yes |
| POST | Create resource | No |
| PUT | Full update | Yes |
| PATCH | Partial update | No (by DRF convention) |
| DELETE | Remove resource (soft-delete via `is_active=False`) | Yes |

### Status Codes

| Code | When |
|------|------|
| 200 | Successful GET, PATCH, DELETE |
| 201 | Successful POST (resource created) |
| 204 | Successful DELETE with no body |
| 400 | Validation errors, malformed input |
| 401 | Missing or invalid JWT |
| 403 | Valid JWT but insufficient permissions |
| 404 | Resource not found or not in user's scope |
| 429 | Rate-limited (auth endpoints) |
| 500 | Unhandled server error |

## Request Headers

| Header | Required | Purpose |
|--------|----------|---------|
| `Authorization: Bearer <access_token>` | Yes (except `PublicAPIMixin` endpoints) | JWT authentication (global default) |
| `X-Company-Id: <uuid>` | Yes (for company-scoped endpoints) | Multi-tenant company scoping |
| `Content-Type: application/json` | Yes (for POST/PATCH/PUT) | Request body format |

**Note:** `Authorization` is enforced by the global `DEFAULT_PERMISSION_CLASSES = IsAuthenticated` — no per-view configuration needed. `X-Company-Id` is resolved by `CompanyContextMiddleware`. If omitted and the user belongs to exactly one company, it auto-resolves. Otherwise, returns `403`.

## Standard Response Format

All APIs follow the response format defined in `.cursorrules`:

### Success Response

```json
{
    "success": true,
    "data": {
        "id": 42,
        "first_name": "John",
        "last_name": "Doe",
        "email": "john@example.com",
        "status": "New",
        "created_at": "2026-03-10T14:30:00Z"
    }
}
```

### Error Response

```json
{
  "success": false,
  "error": {
        "code": "VALIDATION_ERROR",
        "message": "Invalid input"
    }
}
```

### Paginated List Response

```json
{
    "count": 156,
    "next": "http://api.example.com/leads/?page=2",
    "previous": null,
    "results": [
        { "id": 1, "first_name": "John", ... },
        { "id": 2, "first_name": "Jane", ... }
    ]
}
```

## Pagination

Pagination is configured **globally** in `base.py`:

```python
REST_FRAMEWORK = {
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 10,
}
```

All list endpoints are automatically paginated — no per-view setup needed.

| Param | Default | Description |
|-------|---------|-------------|
| `page` | 1 | Page number |

For endpoints using `CustomPagination` (overrides the global default):

| Param | Default | Max | Description |
|-------|---------|-----|-------------|
| `page` | 1 | — | Page number |
| `size` | 10 | 100 | Items per page |

## Authentication & Permission Model

### Global Defaults

These apply to **every endpoint** automatically (configured in `base.py`):

- `DEFAULT_AUTHENTICATION_CLASSES` → `JWTAuthentication`
- `DEFAULT_PERMISSION_CLASSES` → `IsAuthenticated`

ViewSets inherit these defaults. No need to set `permission_classes = [IsAuthenticated]` on individual views.

### Permission Tiers

| Tier | How to Apply | When to Use |
|------|-------------|-------------|
| **Global default** | Do nothing (inherited) | Standard authenticated endpoints |
| **Public** | Add `PublicAPIMixin` to the ViewSet | Login, register, OTP, docs, health |
| **Company-scoped** | Extend `PermissionBaseViewSet` with `permission_basename` | Endpoints requiring company RBAC (e.g., leads) |

### Rule from .cursorrules

> All endpoints are private by default. Public endpoints must explicitly use `PublicAPIMixin`. Public access must always be explicit and visible in the code.

## Authentication Endpoints

| Method | URL | Access | Description |
|--------|-----|--------|-------------|
| POST | `/auth/register/` | `PublicAPIMixin` | Register with email + password |
| POST | `/auth/login/` | `PublicAPIMixin` | Get access + refresh tokens |
| POST | `/auth/token/refresh/` | `PublicAPIMixin` | Rotate refresh token |
| POST | `/auth/logout/` | Global default | Blacklist refresh token |
| POST | `/auth/send-otp/` | `PublicAPIMixin` | Send OTP to email/phone |
| POST | `/auth/verify-otp/` | `PublicAPIMixin` | Verify OTP code |
| GET | `/auth/profile/` | Global default | Get current user profile (includes `companies` array) |
| PATCH | `/auth/profile/` | Global default | Update profile fields |
| POST | `/auth/password-reset/` | `PublicAPIMixin` | Initiate password reset |
| POST | `/auth/password-reset-confirm/` | `PublicAPIMixin` | Confirm new password |
| POST | `/auth/social/google/` | `PublicAPIMixin` | Google SSO login |

## Data Endpoints

All data endpoints require `Authorization: Bearer <token>` (via global default).
Company-scoped endpoints additionally require `X-Company-Id: <uuid>`.

### Leads (Company-Scoped — `PermissionBaseViewSet`)

| Method | URL | Permission Code | Description |
|--------|-----|----------------|-------------|
| GET | `/leads/` | `lead.read` | List leads (paginated, filterable) |
| POST | `/leads/` | `lead.create` | Create a lead |
| GET | `/leads/{id}/` | `lead.read` | Get lead detail |
| PATCH | `/leads/{id}/` | `lead.update` | Update lead fields |
| DELETE | `/leads/{id}/` | `lead.delete` | Soft-delete a lead |

**Filters:** `status`, `source`, `search` (name, email, phone), `ordering`

### Candidates (Global Default)

| Method | URL | Description |
|--------|-----|-------------|
| GET | `/candidates/candidates/` | List candidates |
| POST | `/candidates/candidates/` | Create candidate |
| GET | `/candidates/candidates/{id}/` | Get candidate detail |
| PATCH | `/candidates/candidates/{id}/` | Update candidate |
| DELETE | `/candidates/candidates/{id}/` | Soft-delete candidate |
| GET | `/candidates/candidates/export/` | Export CSV (streamed) |
| POST | `/candidates/candidates/bulk-parse-resume/` | Multipart: repeat field `resumes` for each file; returns `data.results[]` per file (autofill or per-file error); see `CandidateAPIView_BULK_PARSE_RESUME` |

**Filters:** `status`, `search`, `ordering`

### Job Descriptions (Global Default)

| Method | URL | Description |
|--------|-----|-------------|
| GET | `/jobs/job-descriptions/` | List jobs |
| POST | `/jobs/job-descriptions/` | Create job |
| GET | `/jobs/job-descriptions/{id}/` | Get job detail |
| PATCH | `/jobs/job-descriptions/{id}/` | Update job |
| DELETE | `/jobs/job-descriptions/{id}/` | Delete job |

### Email Sync (Global Default)

| Method | URL | Description |
|--------|-----|-------------|
| GET | `/emails/` | List email logs |
| POST | `/emails/` | Create email log |
| GET | `/emails/{id}/` | Get email log detail |
| PUT | `/emails/{id}/` | Update email log (full) |
| PATCH | `/emails/{id}/` | Update email log (partial) |
| DELETE | `/emails/{id}/` | Delete email log |
| POST | `/emails/gmail/inbox/sync/` | Sync Gmail inbox |
| POST | `/emails/gmail/sent/sync/` | Sync Gmail sent |
| POST | `/emails/outlook/inbox/sync/` | Sync Outlook inbox |
| POST | `/emails/outlook/sent/sync/` | Sync Outlook sent |

### LinkedIn Raw Data (Global Default — requires authentication)

| Method | URL | Description |
|--------|-----|-------------|
| GET | `/emails/linkedin-raw-data/` | List LinkedIn raw data |
| POST | `/emails/linkedin-raw-data/` | Create LinkedIn raw data |
| GET | `/emails/linkedin-raw-data/{id}/` | Get LinkedIn raw data detail |
| PUT | `/emails/linkedin-raw-data/{id}/` | Update LinkedIn raw data |
| PATCH | `/emails/linkedin-raw-data/{id}/` | Partial update LinkedIn raw data |
| DELETE | `/emails/linkedin-raw-data/{id}/` | Delete LinkedIn raw data |

### Notes (Global Default)

| Method | URL | Description |
|--------|-----|-------------|
| GET | `/notes/notes/?lead={id}` | Notes for a lead |
| GET | `/notes/notes/?candidate={id}` | Notes for a candidate |
| POST | `/notes/notes/` | Create note |
| PATCH | `/notes/notes/{id}/` | Update note |
| DELETE | `/notes/notes/{id}/` | Delete note |

### Calendar Events (Global Default)

| Method | URL | Description |
|--------|-----|-------------|
| GET | `/event-calendar/calendar-events/` | List events |
| POST | `/event-calendar/calendar-events/` | Create event (with recipients, attachments) |
| PATCH | `/event-calendar/calendar-events/{id}/` | Update event |
| DELETE | `/event-calendar/calendar-events/{id}/` | Delete event |

### Notifications (Global Default — ReadOnlyModelViewSet + custom actions)

| Method | URL | Description |
|--------|-----|-------------|
| GET | `/notifications/notifications/` | List user notifications |
| GET | `/notifications/notifications/{id}/` | Get notification detail |
| POST | `/notifications/notifications/mark-read/` | Bulk mark notifications as read |
| GET | `/notifications/notifications/unread-count/` | Get unread notification count |

## Filtering, Searching & Ordering

Applied via DRF's `SearchFilter`, `OrderingFilter`, and `DjangoFilterBackend`:

```
GET /leads/?search=john&status=New&ordering=-created_at&page=1
```

| Feature | Query Param | Behavior |
|---------|-------------|----------|
| Search | `?search=<term>` | Case-insensitive on name, email, phone, company_name |
| Filter | `?status=New` | Exact match on filter fields |
| Ordering | `?ordering=-created_at` | `-` prefix for descending |
| Pagination | `?page=1` | Page-number pagination (global default) |

Large datasets must support filtering, ordering, and search as per `.cursorrules`.

## Versioning

No URL versioning is currently implemented. When needed, adopt header-based versioning:

```
Accept: application/json; version=2
```

## Rate Limiting

Apply rate limiting to sensitive endpoints as defined in `.cursorrules`:

| Scope | Rate | Endpoints |
|-------|------|-----------|
| `auth_sensitive` | 5/min | `/auth/login/`, `/auth/send-otp/`, `/auth/verify-otp/`, `/auth/password-reset/` |
| `anon` | 20/min | All unauthenticated endpoints |
| `user` | 100/min | All authenticated endpoints |
