# Lead Generation Platform

A Django REST Framework platform for recruiter lead management — with Gmail/Outlook email sync, calendar events, notifications, job descriptions, candidate tracking, and company membership.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Language | Python 3.11+ |
| Framework | Django 4.2 + Django REST Framework |
| API Docs | drf-spectacular (Swagger/OpenAPI) |
| Auth | JWT (SimpleJWT) + Google OAuth |
| Database | SQLite (dev) / PostgreSQL (prod) |
| Storage | AWS S3 (prod) |

---

## Project Layout

```
lead_generation/
│
├── apps/                          # All Django applications
│   ├── authentication/            # JWT auth, registration, OTP, profiles
│   ├── candidates/                # Candidate profiles & tracking
│   ├── email_sync/                # Gmail/Outlook email sync, LinkedIn data
│   ├── companies/                 # Multi-tenant companies, roles, permissions
│   ├── event_calendar/            # Calendar events & recipient notifications
│   ├── jobs/                      # Job descriptions linked to leads
│   ├── leads/                     # Core lead (contact) management
│   ├── notes/                     # Notes attached to leads or candidates
│   └── notifications/             # In-app & email notification system
│
├── core/                          # Shared utilities, enums, base models
├── config/                        # Django settings, WSGI/ASGI, root URLs
├── master/                        # Master data (lookup tables, global configs)
├── softdelete/                    # Soft-delete mixin utilities
│
├── static/                        # Static files
├── media/                         # Uploaded files
├── manage.py
├── requirements.txt
├── .env                           # Local secrets (never commit)
└── db.sqlite3                     # Local dev database
```

---

## App Architecture Convention

Every app follows a strict **modular sub-package** layout:

```
apps/<app_name>/
├── apps.py
├── admin.py
├── urls.py
├── api_descriptions.py        # drf-spectacular schema definitions (if applicable)
├── choices.py                 # App-specific enums/choices (if applicable)
├── signals.py                 # Django signals (if applicable)
│
├── models/
│   ├── __init__.py            # Re-exports all models for backward-compatible imports
│   └── <domain>_model.py      # e.g. lead_model.py, email_model.py
│
├── serializers/
│   ├── __init__.py
│   └── <domain>_serializers.py
│
├── channels/                  # High-level API orchestrators (email_sync)
│   ├── __init__.py
│   └── <provider>_channel.py  # e.g., gmail_channel.py
│
├── selectors/                 # DB query isolation layer
│   ├── __init__.py
│   └── <domain>_selector.py   # e.g., base_selector.py, gmail_selector.py
│
├── services/
│   ├── __init__.py
│   └── <domain>_service.py    # Business logic, DB transactions
│
├── providers/                 # External API integrations
│   ├── __init__.py
│   └── <provider>_client.py   # e.g., gmail_client.py, outlook_client.py
│
└── views/
    ├── __init__.py
    └── <domain>_views.py      # DRF ViewSets / APIViews
```

> **Naming convention:** `{domain}_{type}.py` — e.g. `lead_model.py`, `email_serializers.py`, `job_service.py`

---

## App Overview

### `authentication`
JWT login/logout, Google OAuth, registration, OTP verification, password management, user sessions.

**Models:** `User`, `Session`, `EmailPhoneVerification`

### `candidates`
Candidate profiles with skills, experience, and status tracking.

**Models:** `Candidate`

### `email_sync`
Inbound/outbound email logs synced from Gmail and Outlook (Microsoft Graph). LinkedIn CSV data import. Microsoft Teams notification channels.

**Models:** `EmailLog`, `LinkedInRawData`, `TeamsChannelConfig`  
**Services:** `GmailService`, `OutlookService`, `LeadGenerationService`, `AttachmentParserService`  
**Channels:** `GmailChannel`, `OutlookChannel`

### `companies`
Multi-tenant company management with role-based permissions.

**Models:** `Company`, `CompanyMember`, `Role`, `Permission`

### `event_calendar`
Calendar events linked to a Lead or Candidate. Supports recipients (internal users + external emails) and attachments.

**Models:** `CalendarEvent`, `CalendarEventRecipient`, `CalendarEventAttachment`

### `jobs`
Job descriptions linked to leads with salary/experience range, location, and job type.

**Models:** `JobDescription`

### `leads`
Core contact/lead management. Each lead belongs to a recruiter (owner).

**Models:** `Lead`

### `notes`
Freeform notes attached to exactly one Lead or Candidate.

**Models:** `Note`

### `notifications`
In-app and email notification system with idempotency, bulk mark-read, and unread count.

**Models:** `Notification`  
**Services:** `create_notifications`, `dispatch_outlook_sync`

---

## Quick Start

### 1. Clone & create virtual environment

```bash
git clone https://github.com/markshukla/lead_generation.git
cd lead_generation

python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install --upgrade pip
```

### 2. Install Dependencies

**For Development:**
```bash
pip install -r requirements/dev.txt
# OR if using a single requirements file
pip install -r requirements.txt
```

**For Production:**
```bash
pip install -r requirements/prod.txt
# OR if using a single requirements file
pip install -r requirements.txt
```

### 3. Configure environment

Copy the tracked template and fill in values **on each machine** (`.env` is not in git):

```bash
cd backend
cp .env.example .env
```

Minimum for resume autofill on a new laptop:

1. **Database** — set `DATABASE_*` and run `python manage.py migrate`
2. **CORS** — keep `CORS_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000`
3. **Resume parsing** — rule-based PDF/DOCX parsing works after `pip install -r requirements/dev.txt` (includes `pdfplumber` + `pypdf`). Optional AI fallback: set `GEMINI_API_KEY` and `RESUME_LLM_PROVIDER=gemini` in `.env`, then restart Django.
4. **Frontend** — in `frontend/`, run `cp .env.example .env.local` and set `NEXT_PUBLIC_API_URL=http://localhost:8000`

```env
# For Development
DJANGO_SETTINGS_MODULE=config.settings.dev
DEBUG=True
SECRET_KEY=your-secret-key-here
ALLOWED_HOSTS=127.0.0.1,localhost

# PostgreSQL (see .env.example for full list)
DATABASE_NAME=lead_generation
DATABASE_USER=your_user
DATABASE_PASSWORD=your_password
DATABASE_HOST=localhost
DATABASE_PORT=5432

# Resume autofill — rules-only (no API key required)
RESUME_LLM_PROVIDER=none

# Optional AI fallback (copy GEMINI_API_KEY from https://aistudio.google.com/app/apikey)
# RESUME_LLM_PROVIDER=gemini
# GEMINI_API_KEY=your-key-here
```

> ⚠️ Never commit `.env` to version control. Copy secrets manually or use your team's password manager.

### 4. Apply migrations & create superuser

```bash
python manage.py migrate
python manage.py createsuperuser
```

### 5. Run server

**For Development:**
```bash
python manage.py runserver
```

**For Production:**
```bash
gunicorn config.settings.wsgi:application --bind 0.0.0.0:8000
```

| URL | Description |
|---|---|
| `http://127.0.0.1:8000/` | API root |
| `http://127.0.0.1:8000/docs/` | Swagger UI (drf-spectacular) |
| `http://127.0.0.1:8000/admin/` | Django Admin |

---

## API Endpoints (summary)

| Prefix | App | Description |
|---|---|---|
| `/api/auth/` | authentication | Login, register, OTP, profile |
| `/api/leads/` | leads | Lead CRUD |
| `/api/candidates/` | candidates | Candidate CRUD |
| `/api/jobs/job-descriptions/` | jobs | Job description CRUD |
| `/api/notes/notes/` | notes | Note CRUD |
| `/api/calendar-events/` | event_calendar | Calendar event CRUD |
| `/api/notifications/notifications/` | notifications | List, mark-read, unread count |
| `/api/emails/` | email_sync | Email log CRUD + sync actions |
| `/api/email-sync/linkedin-raw-data/` | email_sync | LinkedIn CSV data |
| `/api/companies/...` | companies | Company & member management |

---

## System Check

```bash
# Verify 0 Django issues
python manage.py check

# Verify no unapplied migrations
python manage.py migrate --check
```

---

## Key Design Decisions

- **Modular sub-packages** — `models/`, `serializers/`, `services/`, `views/` in every app for separation of concerns.
- **Backward-compatible `__init__.py`** — All packages re-export their symbols so existing import paths (`from apps.leads.models import Lead`) never break.
- **Service layer** — All business logic and DB transactions live in `services/`, integrity at the database level.
- **drf-spectacular** — All viewsets are annotated with `@extend_schema_view` for accurate OpenAPI docs.
