from __future__ import annotations
from uuid import UUID
from apps.event_calendar.models import CalendarEventRecipient


def _as_uuid(val):
    if not val:
        return None
    if isinstance(val, UUID):
        return val
    try:
        return UUID(str(val))
    except Exception:
        return None


def recipients_sync(*, event, recipients: list[dict]) -> None:
    existing = {r.id: r for r in event.recipients.all()}
    seen: set = set()

    for r in recipients:
        rid = _as_uuid(r.get("id"))

        user_id = r.get("user_id", None)
        if user_id is None:
            user_id = r.get("user")

        email = r.get("email")

        if (not user_id and not email) or (user_id and email):
            raise ValueError("Recipient must have exactly one of user_id or email")

        if rid and rid in existing:
            obj = existing[rid]
            obj.recipient_type = r.get("recipient_type", obj.recipient_type)
            obj.user_id = user_id
            obj.email = email
            obj.save(update_fields=["recipient_type", "user", "email", "updated_at"])
            seen.add(rid)
        else:
            CalendarEventRecipient.objects.create(
                event=event,
                recipient_type=r.get("recipient_type"),
                user_id=user_id,
                email=email,
            )

    delete_ids = set(existing.keys()) - seen
    if delete_ids:
        event.recipients.filter(id__in=delete_ids).delete()
