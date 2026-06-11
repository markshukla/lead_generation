# Environment Setup

## Prerequisites

| Tool | Version | Check |
|------|---------|-------|
| Python | 3.11.x | `python3 --version` |
| PostgreSQL | 14+ | `psql --version` |
| pip | Latest | `pip --version` |
| Git | Any | `git --version` |

## Project Structure

```
lead_generation_backend/
├── manage.py                # Entry point — supports `python manage.py run dev`
├── config/settings/
│   ├── base.py              # Shared settings (all environments)
│   ├── dev.py               # Development (DEBUG=True, debug-toolbar)
│   ├── prod.py              # Production (DEBUG=False, gunicorn)
│   ├── urls.py              # Root URL configuration
│   └── wsgi.py / asgi.py
├── requirements/
│   ├── base.txt             # Core dependencies (Django, DRF, JWT, S3, etc.)
│   ├── dev.txt              # Dev tools (debug-toolbar, pytest, coverage, factory_boy)
│   └── prod.txt             # Production (gunicorn)
├── .env                     # Local environment variables (never committed)
├── .env.prod                # Production env template
└── apps/                    # Feature applications
```

## Step-by-Step Setup

### 1. Clone the Repository

```bash
git clone <repository-url>
cd lead_generation_backend
```

### 2. Create Virtual Environment

```bash
python3.11 -m venv venv
source venv/bin/activate        # macOS / Linux
# venv\Scripts\activate         # Windows
```

### 3. Install Dependencies

```bash
# For development:
pip install -r requirements/dev.txt

# For production:
pip install -r requirements/prod.txt
```

### 4. Set Up PostgreSQL

```bash
# Create the database
psql -U postgres
CREATE DATABASE lead_generation;
CREATE USER your_username WITH PASSWORD 'your_password';
GRANT ALL PRIVILEGES ON DATABASE lead_generation TO your_username;
\q
```

### 5. Configure Environment Variables

Copy `.env` template and fill in your local values:

```bash
cp .env.example .env    # Or create from scratch
```

**Required variables:**

```env
# Core
DJANGO_PROJECT_NAME=lead_generation
DEBUG=True
SECRET_KEY=<generate-a-random-key>
ALLOWED_HOSTS=localhost,127.0.0.1

# Database
DATABASE_NAME=lead_generation
DATABASE_USER=your_username
DATABASE_PASSWORD=your_password
DATABASE_HOST=localhost
DATABASE_PORT=5432

# JWT
ACCESS_TOKEN_LIFETIME=30
REFRESH_TOKEN_LIFETIME=1440

# CORS
CORS_ORIGIN_ALLOW_ALL=True
CORS_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000

# Email (required — SMTP config)
EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
EMAIL_HOST=smtp.gmail.com
EMAIL_USE_TLS=True
EMAIL_PORT=587
EMAIL_HOST_USER=<your-email>
EMAIL_USERNAME=<your-email>
EMAIL_HOST_PASSWORD=<app-password>
DEFAULT_FROM_EMAIL=<your-email>

# Azure / Microsoft (for Outlook sync)
AZURE_CLIENT_ID=<client-id>
AZURE_TENANT_ID=<tenant-id>

# Google (for Gmail sync + SSO)
GOOGLE_DEBUG_TOKEN_URL=https://www.googleapis.com/oauth2/v3/tokeninfo
GOOGLE_CLIENT_ID=<client-id>
GOOGLE_CLIENT_ID_ANDROID=
GOOGLE_CLIENT_ID_IOS=
GOOGLE_CLIENT_ID_WEB=<client-id>

# Facebook SSO
FACEBOOK_USERINFO_URL=https://graph.facebook.com/v18.0/me
FACEBOOK_DEBUG_TOKEN_URL=https://graph.facebook.com/debug_token
FACEBOOK_APP_ID=
FACEBOOK_APP_SECRET=

# LinkedIn SSO
LINKEDIN_USERINFO_URL=https://api.linkedin.com/v2/userinfo
LINKEDIN_DEBUG_TOKEN_URL=https://www.linkedin.com/oauth/v2/introspectToken
LINKEDIN_CLIENT_ID=
LINKEDIN_CLIENT_SECRET=

# S3 (set USE_S3=False to use local file storage)
USE_S3=False

# Notifications
NOTIF_EMAIL_ENABLED=0
NOTIF_INAPP_ENABLED=1
NOTIF_ENABLED_CHANNELS=in_app
NOTIF_DISPATCH_SYNC=1
```

### Resume upload size limits

Set both in backend `.env` / `.env.prod` (deploy scripts source the same file):

| Variable | Example | Role |
|----------|---------|------|
| `MAX_RESUME_FILE_SIZE_MB` | `10` | Backend validation (`core/upload_limits.py`) and frontend via `GET /config/public/`. |
| `NGINX_CLIENT_MAX_BODY_SIZE_MB` | `12` | Written to nginx `client_max_body_size` on deploy. **Must be greater than** `MAX_RESUME_FILE_SIZE_MB`. |

Deploy scripts fail fast if nginx limit ≤ resume limit. After changing either value, redeploy backend **and** frontend so nginx is regenerated.

**Bulk parse:** `RESUME_BULK_MAX_FILES` (default `20`) caps files per request. `RESUME_BULK_MAX_TOTAL_BYTES` defaults to `max_files × max_resume_file_bytes` when unset (`0`).

**New machine checklist (resume autofill):**

```bash
cd backend && cp .env.example .env   # fill DATABASE_* and optional GEMINI_API_KEY
pip install -r requirements/dev.txt  # pdfplumber + pypdf for PDF resumes
python manage.py migrate
cd ../frontend && cp .env.example .env.local   # set NEXT_PUBLIC_API_URL=http://localhost:8000
```

Rule-based autofill works with `RESUME_LLM_PROVIDER=none`. Set `GEMINI_API_KEY` only if you want AI to fill missing fields.

### 6. Run Migrations

```bash
python manage.py migrate
```

### 7. Create a Superuser

```bash
python manage.py createsuperuser
```

### 8. Start the Development Server

```bash
# Standard way:
python manage.py runserver

# Shortcut (uses dev settings automatically):
python manage.py run dev
```

The server starts at `http://localhost:8000`.

## Key URLs

| URL | Purpose |
|-----|---------|
| `http://localhost:8000/admin/` | Django admin panel |
| `http://localhost:8000/docs/` | Swagger API documentation |
| `http://localhost:8000/redocs/` | ReDoc API documentation |
| `http://localhost:8000/health/` | Health check endpoint |

## Settings Architecture

The project uses split settings via `django-environ`:

```
manage.py
  └── DJANGO_SETTINGS_MODULE = config.settings.dev   (default)

config/settings/
  ├── base.py     ← All shared config (DB, JWT, DRF, CORS, logging, apps)
  ├── dev.py      ← imports base.py + adds DEBUG=True, debug-toolbar
  └── prod.py     ← imports base.py + adds DEBUG=False, gunicorn, HSTS
```

### How `manage.py` Selects Settings

The custom `manage.py` supports a shortcut:

```bash
python manage.py run dev      # Uses config.settings.dev
python manage.py run prod     # Uses config.settings.prod
python manage.py runserver    # Defaults to config.settings.dev
```

### Overriding Settings Module

```bash
DJANGO_SETTINGS_MODULE=config.settings.prod python manage.py runserver
```

## Dependencies

### Base (`requirements/base.txt`)

| Category | Key Packages |
|----------|-------------|
| Framework | `Django==4.2.19`, `djangorestframework==3.15.2` |
| Auth | `djangorestframework-simplejwt==5.3.1`, `PyJWT==2.10.1` |
| API Docs | `drf-spectacular==0.27.2` |
| Database | `psycopg2-binary==2.9.8` |
| Storage | `boto3==1.42.34`, `django-storages==1.14.6` |
| Email Sync | `msal==1.34.0` (Outlook), `google-api-python-client==2.190.0` (Gmail) |
| CORS | `django-cors-headers==4.4.0` |
| Admin UI | `django-jazzmin==3.0.1` |
| Filtering | `django-filter==24.3` |
| Files | `openpyxl==3.1.5` |
| Logging | `colorlog==6.10.1`, `python-json-logger==4.0.0` |

### Dev (`requirements/dev.txt`)

| Package | Purpose |
|---------|---------|
| `django-debug-toolbar==4.4.6` | SQL query inspector, template profiler |
| `pytest==8.0.0` | Test runner |
| `pytest-django==4.8.0` | Django test integration |
| `coverage>=7.10.6` | Code coverage reporting |
| `pytest-cov==7.0.0` | Coverage plugin for pytest |
| `factory_boy==3.3.0` | Test data factories |

### Prod (`requirements/prod.txt`)

| Package | Purpose |
|---------|---------|
| `gunicorn==24.1.1` | Production WSGI server |

## Logging

Logging is configured in `base.py` with structured JSON output:

| Handler | Output | Level |
|---------|--------|-------|
| `console` | Terminal (color-coded) | DEBUG (dev) / INFO (prod) |
| `file_app` | `logs/django.log` (50MB, 7 backups) | DEBUG (dev) / INFO (prod) |
| `file_error` | `logs/errors.log` (50MB, 7 backups) | WARNING (dev) / ERROR (prod) |

### Enable SQL Query Logging

```env
LOG_SQL=True
```

This logs all SQL queries to console and file — useful for catching N+1 queries during development.

## Running Tests

```bash
# Run all tests
pytest

# With coverage
pytest --cov=apps --cov-report=term-missing -v

# Run tests for a specific app
pytest apps/leads/tests/ -v

# Run a single test
pytest apps/authentication/tests/test_views.py::TestLoginView -v
```

## Common Management Commands

```bash
# Database
python manage.py migrate                    # Apply all migrations
python manage.py makemigrations leads       # Create migration for leads app
python manage.py sqlmigrate leads 0008      # Preview SQL for a migration
python manage.py showmigrations             # List all migration status

# User management
python manage.py createsuperuser            # Create admin user

# Shell
python manage.py shell                      # Django shell (interactive)

# Static files (production)
python manage.py collectstatic              # Collect static files to STATIC_ROOT

# Check for issues
python manage.py check                      # Run system checks
python manage.py check --deploy             # Production deployment checklist
```

## File Storage

Controlled by the `USE_S3` environment variable:

| `USE_S3` | Storage | Media URL |
|----------|---------|-----------|
| `False` | Local disk (`media/` directory) | `/media/` |
| `True` | AWS S3 bucket | `https://<bucket>.s3.amazonaws.com/media/` |

When using S3, configure:

```env
USE_S3=True
AWS_ACCESS_KEY_ID=<key>
AWS_SECRET_ACCESS_KEY=<secret>
AWS_STORAGE_BUCKET_NAME=<bucket-name>
AWS_S3_REGION_NAME=ap-south-1
```

## Troubleshooting

### `ModuleNotFoundError: No module named 'colorlog'`

Dependencies not installed. Run:

```bash
pip install -r requirements/dev.txt
```

### `django.db.utils.OperationalError: could not connect to server`

PostgreSQL is not running or credentials are wrong. Check:

```bash
pg_isready -h localhost -p 5432
```

### `CORS errors in browser`

Ensure `.env` has:

```env
CORS_ORIGIN_ALLOW_ALL=True
CORS_ALLOWED_ORIGINS=http://localhost:3000
```

And `x-company-id` is in `CORS_ALLOW_HEADERS` in `base.py`.

### Migrations out of sync

```bash
python manage.py showmigrations    # Check which are applied
python manage.py migrate           # Apply pending
```

If conflicts exist after a merge:

```bash
python manage.py makemigrations --merge
```

## Production deploy (EC2)

Deploy from your **Mac**, not from inside the EC2 shell. The scripts read [`backend/.env.prod`](../.env.prod) locally and copy it to the server on every run (default: `/home/ec2-user/configs/.env.prod`). That file is gitignored — keep secrets only on your machine and on EC2.

### Workflow

1. On your Mac, commit and push application code (not `.env.prod`):

```bash
cd lead_generation
git checkout fullstack-dev
git pull origin fullstack-dev
git add .
git commit -m "your message"
git push origin fullstack-dev
```

2. Update `backend/.env.prod` locally (`EC2_HOST`, `KEY_PATH`, `REMOTE_ENV_FILE`, `STATIC_ROOT`, `MEDIA_ROOT`, database secrets, etc.).

3. Run deploy scripts from the repo:

```bash
chmod +x scripts/deploy/deploy_backend_ec2.sh scripts/deploy/deploy_frontend_ec2.sh
./scripts/deploy/deploy_backend_ec2.sh
./scripts/deploy/deploy_frontend_ec2.sh
```

Optional explicit env file path:

```bash
export DEPLOY_ENV_FILE="$(pwd)/backend/.env.prod"
./scripts/deploy/deploy_backend_ec2.sh
```

### What the scripts do on EC2

| Step | Backend script | Frontend script |
|------|----------------|-----------------|
| Git | `git fetch` then `git reset --hard origin/<BRANCH>` (default) | Same repo sync |
| Env | SCP local `.env.prod` → `REMOTE_ENV_FILE` | SCP `frontend/.env.production` |
| App | venv, migrate, collectstatic, Gunicorn, Nginx | `npm ci` / build, systemd, Nginx |
| DB | Local Postgres: install contrib, `CREATE EXTENSION pg_trgm` before migrate | — |

`DEPLOY_GIT_RESET_HARD=true` (default in `.env.prod`) makes the EC2 clone match GitHub exactly. Server-only changes (for example `frontend/package.json` after `npm install`) are discarded so deploy never fails with “behind origin” + dirty working tree.

Set `DEPLOY_GIT_RESET_HARD=false` only if you intentionally keep local patches on EC2 and want `git pull --ff-only` (fails if the tree is dirty).

Paths outside the repo are **not** reset by git: `REMOTE_ENV_FILE`, `STATIC_ROOT`, `MEDIA_ROOT`, and `backend/.venv`.

### One-time fix if EC2 is already dirty or behind

SSH into the instance and run:

```bash
cd /home/ec2-user/lead_generation
git fetch origin fullstack-dev
git checkout fullstack-dev
git reset --hard origin/fullstack-dev
```

Or run `./scripts/deploy/deploy_backend_ec2.sh` from your Mac after the script update — it performs the same reset automatically.

Do not commit `package.json` / `package-lock.json` from EC2 unless those edits are meant to be pushed from your Mac.
