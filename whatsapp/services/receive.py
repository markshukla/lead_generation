from __future__ import annotations

from django.db import IntegrityError, transaction
from django.utils import timezone

from core.enums import DirectionChoice, MsgDeliveryStatus
from whatsapp.choices import WhatsAppMessageType
from whatsapp.models import WhatsAppAccount, WhatsAppMessage


def _ts_to_dt(ts: str | int | None):
    if ts is None:
        return None
    try:
        return timezone.datetime.fromtimestamp(int(ts), tz=timezone.get_current_timezone())
    except Exception:
        return None


def _normalize_wa_id(phone_digits: str | None) -> str:
    s = "".join(ch for ch in (phone_digits or "") if ch.isdigit())
    return f"+{s}" if s else ""


TYPE_MAP: dict[str, str] = {
    "text": WhatsAppMessageType.TEXT,
    "image": WhatsAppMessageType.IMAGE,
    "document": WhatsAppMessageType.DOCUMENT,
    "audio": WhatsAppMessageType.AUDIO,
    "video": WhatsAppMessageType.VIDEO,
    "button": WhatsAppMessageType.TEXT,  
}


def _allowed_status_values() -> set[str]:
    return {choice[0] for choice in MsgDeliveryStatus.choices}


@transaction.atomic
def ingest_whatsapp_webhook(payload: dict) -> None:
    """
    Handles:
    - inbound messages (value.messages[])
    - outbound status updates (value.statuses[]) [web:701][web:702]
    """
    allowed_status = _allowed_status_values()

    for entry in payload.get("entry", []) or []:
        for change in entry.get("changes", []) or []:
            value = change.get("value") or {}

            metadata = value.get("metadata") or {}
            phone_number_id = metadata.get("phone_number_id")
            if not phone_number_id:
                continue

            account = WhatsAppAccount.objects.filter(
                phone_number_id=phone_number_id,
                is_active=True,
            ).first()
            if not account:
                continue

            # -------- Inbound messages --------
            contacts = value.get("contacts") or []
            contact_name = ""
            if contacts:
                contact_name = ((contacts[0].get("profile") or {}).get("name") or "").strip()

            for m in value.get("messages", []) or []:
                wam_id = (m.get("id") or "").strip()
                if not wam_id:
                    continue  

                meta_type = (m.get("type") or "text").strip()
                message_type = TYPE_MAP.get(meta_type, WhatsAppMessageType.TEXT)

                from_phone = _normalize_wa_id(m.get("from"))
                provider_ts = _ts_to_dt(m.get("timestamp"))

                body = ""
                if meta_type == "text":
                    body = ((m.get("text") or {}).get("body") or "").strip()
                elif meta_type == "button":
                    body = ((m.get("button") or {}).get("text") or "").strip()
                elif meta_type in ("image", "document", "video", "audio"):
                    body = ((m.get(meta_type) or {}).get("caption") or "").strip()

                raw = {"message": m, "contact_name": contact_name, "metadata": metadata}

                try:
                    WhatsAppMessage.objects.create(
                        account=account,
                        wam_id=wam_id,
                        phone_number=from_phone,
                        message_type=message_type,
                        message_body=body,
                        media_url=None,
                        direction=DirectionChoice.INBOUND,
                        status=None,
                        raw_payload=raw,
                        provider_timestamp=provider_ts,
                    )
                except IntegrityError:
                    pass

            # -------- Outbound status updates --------

            for st in value.get("statuses", []) or []:
                wam_id = (st.get("id") or "").strip()
                new_status = (st.get("status") or "").strip()
                provider_ts = _ts_to_dt(st.get("timestamp"))

                if not wam_id or not new_status:
                    continue

                if new_status not in allowed_status:
                    continue

                msg = (
                    WhatsAppMessage.objects.select_for_update()
                    .filter(
                        account=account,
                        wam_id=wam_id,
                        direction=DirectionChoice.OUTBOUND,
                    )
                    .first()
                )
                if not msg:
                    continue


                merged = dict(msg.raw_payload or {})
                merged["latest_status"] = st
                merged.setdefault("statuses", [])
                merged["statuses"].append(st)

                msg.status = new_status
                msg.raw_payload = merged
                if provider_ts:
                    msg.provider_timestamp = provider_ts
                msg.save(update_fields=["status", "raw_payload", "provider_timestamp"])
