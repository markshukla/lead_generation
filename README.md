# Lead Generation Platform

A Django-based Lead Generation platform with Outlook Email Sync, WhatsApp integration, notifications, calendar events, and multi-module business logic.

---

## Project Structure

```text
lead_generation/
├── authentication/        # Auth, login, registration, JWT, Google auth
├── candidates/            # Candidate profiles & data
├── communication/         # Internal / external communication logic
├── core/                  # Shared utilities, enums, base models
├── event_calendar/        # Calendar events & reminders
├── jobs/                  # Job postings & job-related logic
├── leads/                 # Lead management
├── master/                # Master data (lookups, configs)
├── notifications/         # In-app notifications
├── notes/                 # Notes attached to entities
├── whatsapp/              # WhatsApp integration (Meta API, webhooks)
│   ├── services/
│   │   ├── send.py        # Outbound WhatsApp messages
│   │   └── receive.py     # Webhook ingestion
│   ├── serializers/
│   ├── views.py
│   └── models.py
├── softdelete/            # Soft delete utilities
├── static/                # Static files
├── media/                 # Uploaded media
├── _env/                  # Environment configs
├── venv/                  # Python virtual environment
├── manage.py
├── requirements.txt
├── db.sqlite3             # Local dev DB
├── token_cache.json
├── auth_setup.py
├── find_chat_id.py
├── test_s3_upload.py
└── README.md


## Tech Stack

- Python 3.11+
- Django 4.2.19
- Django REST Framework
- SQLite (local development)
- PostgreSQL (recommended for production)

---

## Installation

### Prerequisites

#### 1. Install Python

Install **Python 3.11.14** (recommended).

Verify installation:
```bash
python3 --version
pip3 --version
Reference:
https://docs.python.org/3/using/index.html

2. Install Database
Option A: SQLite (Local Development – Default)
No installation required.
Project already includes db.sqlite3.

Option B: PostgreSQL (Recommended)
Install PostgreSQL and create a database/user for the project.

3. Clone the Repository
git clone <https://github.com/markshukla/lead_generation.git>
cd lead_generation

Quick Start (Local Development)

1. Create & Activate Virtual Environment
python -m venv .venv
source venv/bin/activate   # Windows: venv\Scripts\activate
python.exe -m pip install --upgrade pip

2. Install Dependencies
pip install -r requirements.txt

3. Environment Configuration
Create a .env file in the same directory as manage.py.

touch .env
Example .env:

DEBUG=True
SECRET_KEY=your-secret-key
ALLOWED_HOSTS=127.0.0.1,localhost

DATABASE_URL=sqlite:///db.sqlite3
# For PostgreSQL:
# DATABASE_URL=postgres://user:password@localhost:5432/lead_generation

⚠️ Do not commit .env to git
Make sure .env is added to .gitignore.

4. Run Database Migrations
python manage.py migrate

5. Create Superuser
python manage.py createsuperuser

6. Run Development Server
python manage.py runserver
Server will be available at:

http://127.0.0.1:8000/
Docs Panel
http://127.0.0.1:8000/docs/
Admin Panel
http://127.0.0.1:8000/admin/
