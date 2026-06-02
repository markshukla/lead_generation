# Candidate email conversations — deploy runbook

## 1. Migrate

```bash
cd lead_generation/backend
python3 manage.py migrate email_sync
```

## 2. Configure `.env`

- `OUTLOOK_MAILBOX` — company UPN (required for direction + send)
- `AZURE_*` — tenant, client id, secret
- Graph app permission: **Mail.Send** (application) with admin consent

## 3. Backfill (existing data)

```bash
python3 manage.py backfill_email_candidate_links
python3 manage.py backfill_conversation_threads
```

## 4. Sync mailboxes

Trigger incremental sync for **Inbox** and **SentItems** (admin email sync UI or API).

## 5. Deploy frontend

Contact page uses thread APIs:

- `GET /candidates/candidates/{id}/email-threads/`
- `GET /emails/threads/{id}/messages/`
- `POST /candidates/candidates/{id}/send-email/`
- `POST /emails/threads/{id}/reply/`

Legacy `GET .../emails/` remains for one release.

## 6. Verify

- Open `/candidates/{id}/contact` — thread list + merged timeline
- No Graph calls on page load (network tab)
- Send reply creates outbound row and refreshes thread
