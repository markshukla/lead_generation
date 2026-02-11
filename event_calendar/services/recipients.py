from event_calendar.models import CalendarEventRecipient


def recipients_sync(*, event, recipients: list[dict]) -> None:
    existing = {r.id: r for r in event.recipients.all()}
    seen = set()

    for r in recipients:
        user = r.get("user")
        email = r.get("email")

        if (not user and not email) or (user and email):
            # raise normal ValueError
            raise ValueError("Recipient must have exactly one of user or email")

        rid = r.get("id")
        if rid and rid in existing:
            obj = existing[rid]
            obj.recipient_type = r.get("recipient_type", obj.recipient_type)
            obj.user = user
            obj.email = email
            obj.save(update_fields=["recipient_type", "user", "email", "updated_at"])
            seen.add(rid)
        else:
            CalendarEventRecipient.objects.create(event=event, **r)

    delete_ids = set(existing.keys()) - seen
    if delete_ids:
        event.recipients.filter(id__in=delete_ids).delete()
