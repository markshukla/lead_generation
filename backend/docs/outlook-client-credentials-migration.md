# Outlook Integration — Client Credentials

Backend-only Microsoft Graph integration for a **single shared business mailbox**. Authentication is fully automated — no manual login, no token files, no per-user OAuth.

## How it works

- **Auth**: `ConfidentialClientApplication` + client credentials flow
- **Permissions**: Microsoft Graph **application** permissions (admin consent required)
- **Token**: Acquired at runtime, cached in memory per process, auto-refreshed before expiry
- **API**: `/users/{OUTLOOK_MAILBOX}/mailFolders/{folder}/messages`

```
POST /emails/outlook/inbox/sync/
        ↓
OutlookChannel → OutlookService
        ↓
MicrosoftGraphClient
        ↓
OutlookClientCredentialsAuth (in-memory token)
        ↓
GET /users/{OUTLOOK_MAILBOX}/mailFolders/Inbox/messages
        ↓
EmailLog saved
```

## Environment variables

```env
AZURE_TENANT_ID=<your-org-tenant-guid>
AZURE_CLIENT_ID=<app-registration-client-id>
AZURE_CLIENT_SECRET=<client-secret>
OUTLOOK_MAILBOX=recruiting@yourcompany.com
```

`OUTLOOK_MAILBOX` is the UPN (email) or Azure AD object ID of the shared mailbox.

Optional:

```env
DEFAULT_SYNC_MAX_PAGES=5
MAX_EMAIL_BODY_LENGTH=50000
```

## Azure Portal setup

### 1. App registration

- Azure Portal → **App registrations** → create or select your app
- **Supported account types**: Single tenant (this organization only)

### 2. Client secret

- **Certificates & secrets** → New client secret
- Copy the value into `AZURE_CLIENT_SECRET` immediately

### 3. Application permissions

API permissions → Microsoft Graph → **Application permissions**:

| Permission | Purpose |
|------------|---------|
| `Mail.Read` | Read mailbox messages |
| `Mail.ReadWrite` | Read/write (attachments, future send) |
| `User.Read.All` | Resolve mailbox user |

Optional for Teams notifications:

| Permission | Purpose |
|------------|---------|
| `Chat.Read.All` | List chats (`find_chat_id.py`) |
| `ChatMessage.Send` | Send Teams notifications |

Click **Grant admin consent for [your org]**.

### 4. Exchange Application Access Policy (if needed)

If Graph returns access denied after admin consent, an Exchange admin may need an **Application Access Policy** scoped to the shared mailbox. See [Microsoft docs](https://learn.microsoft.com/en-us/graph/auth-limit-mailbox-access).

## Sync endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/emails/outlook/inbox/sync/` | Sync Inbox |
| `POST` | `/emails/outlook/sent/sync/` | Sync SentItems |

Optional body/query: `{"max_pages": 1}` to limit pages during testing.

Requires CRM JWT (`Authorization: Bearer <token>`).

## Test sync

```bash
python3 manage.py runserver

curl -X POST http://localhost:8000/auth/login/ \
  -H "Content-Type: application/json" \
  -d '{"email":"...","password":"..."}'

curl -X POST http://localhost:8000/emails/outlook/inbox/sync/ \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"max_pages": 1}'
```

Swagger UI: `http://localhost:8000/docs/`

## Code layout

```
apps/email_sync/providers/
├── base.py              # BaseMailProvider interface
├── outlook_auth.py      # Client credentials + in-memory token cache
└── outlook_client.py    # Graph HTTP, retry/throttle, mailbox-scoped URLs

apps/email_sync/services/
└── outlook_service.py   # Parse + save emails

apps/email_sync/channels/
└── outlook_channel.py   # Sync orchestration
```

## Production recommendations

1. **Secrets** — Store `AZURE_CLIENT_SECRET` in a secrets manager (AWS Secrets Manager, Azure Key Vault), not plain `.env`.
2. **Mailbox** — Use a dedicated shared recruiting mailbox; set `OUTLOOK_MAILBOX` to its UPN.
3. **Monitoring** — Log Graph 429/401 errors; alert on repeated auth failures.
4. **Workers** — Each Gunicorn/Celery worker holds its own in-memory token (short-lived; cheap to refresh).
5. **Cron/Celery** — Reuse `OutlookChannel(user=...).run_sync()` in a periodic task.

## Future extension points

| Need | Approach |
|------|----------|
| Multiple mailboxes | `MicrosoftGraphClient(mailbox="other@company.com")` or loop over a mailbox list |
| Celery sync | `OutlookChannel(user=system_user).run_sync()` in a shared task |
| Send mail | `Mail.Send` application permission + `POST /users/{mailbox}/sendMail` |

## Troubleshooting

| Error | Likely cause |
|-------|----------------|
| `Missing: AZURE_CLIENT_SECRET` | Secret not in `.env` |
| `Missing: OUTLOOK_MAILBOX` | Mailbox UPN not configured |
| `AADSTS7000215` | Invalid client secret |
| `ErrorAccessDenied` on Graph | Admin consent missing or Application Access Policy required |
| `404` on `/users/.../messages` | Wrong mailbox UPN or mailbox does not exist |
