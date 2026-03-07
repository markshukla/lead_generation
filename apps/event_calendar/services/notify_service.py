from django.conf import settings
from django.core.mail import EmailMessage

from apps.event_calendar.models import CalendarEvent, CalendarEventRecipient
from apps.event_calendar.choices import RecipientType
from apps.notifications.services.notification_create import create_notifications


def _uniq_users(users):
    seen, out = set(), []
    for u in users:
        if not u:
            continue
        if u.id in seen:
            continue
        seen.add(u.id)
        out.append(u)
    return out


def _uniq_emails(emails):
    seen, out = set(), []
    for e in emails:
        if not e:
            continue
        k = e.strip().lower()
        if k in seen:
            continue
        seen.add(k)
        out.append(e.strip())
    return out


def _build_event_recipients(event: CalendarEvent):
    """
    Internal users: event.created_by + CalendarEventRecipient.user
    External emails: CalendarEventRecipient.email split into TO / CC
    """
    internal_users = [event.created_by] if event.created_by else []
    to_emails, cc_emails = [], []

    qs = CalendarEventRecipient.objects.filter(event=event).select_related("user")
    for r in qs:
        if r.user_id:
            internal_users.append(r.user)

        if r.email:
            if r.recipient_type == RecipientType.TO:
                to_emails.append(r.email)
            elif r.recipient_type == RecipientType.CC:
                cc_emails.append(r.email)

    return _uniq_users(internal_users), _uniq_emails(to_emails), _uniq_emails(cc_emails)


def notify_calendar_event_created(event_id):
    event = CalendarEvent.objects.get(id=event_id)
    internal_users, to_emails, cc_emails = _build_event_recipients(event)

    title = f"Event created: {event.subject}"
    body = event.description or ""
    base_key = f"calendar_event:{event.id}:created"

    
    create_notifications(
        users=internal_users,
        title=title,
        body=body,
        category="calendar_event_created",
        base_key=base_key,
        data={
            "event_id": str(event.id),
            "entity_type": event.entity_type,  # "lead" / "candidate"
            "start_at": event.start_at.isoformat(),
            "end_at": event.end_at.isoformat(),
        },
    )

   
    if getattr(settings, "NOTIFICATIONS", {}).get("EMAIL_ENABLED", False) and (to_emails or cc_emails):
        EmailMessage(subject=title, body=body, to=to_emails, cc=cc_emails).send(fail_silently=False)
