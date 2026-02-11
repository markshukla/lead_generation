# whatsapp/services/send.py
from __future__ import annotations

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from core.enums import DirectionChoice, MsgDeliveryStatus
from whatsapp.choices import WhatsAppMessageType
from whatsapp.clients import MetaClient, MetaApiError
from whatsapp.models import WhatsAppAccount, WhatsAppMessage


def _normalize_e164(phone: str) -> str:
    phone = (phone or "").strip()
    digits = "".join(ch for ch in phone if ch.isdigit())
    return f"+{digits}" if digits else ""


def _resolve_account(account_id=None) -> WhatsAppAccount:
    if account_id:
        acc = WhatsAppAccount.objects.filter(id=account_id, is_active=True).first()
        if acc:
            return acc

    default_id = getattr(settings, "WHATSAPP_DEFAULT_ACCOUNT_ID", None)
    if default_id:
        acc = WhatsAppAccount.objects.filter(id=default_id, is_active=True).first()
        if acc:
            return acc

    acc = WhatsAppAccount.objects.filter(is_active=True).order_by("created_at").first()
    if not acc:
        raise RuntimeError("No active WhatsApp account found")
    return acc


@transaction.atomic
def send_text_message(
    *,
    account_id=None,
    to_phone_e164: str,
    text: str,
    preview_url: bool = False,
    content_object=None,
) -> WhatsAppMessage:
    account = _resolve_account(account_id)
    to_phone_e164 = _normalize_e164(to_phone_e164)

    msg = WhatsAppMessage.objects.create(
        account=account,
        phone_number=to_phone_e164,
        direction=DirectionChoice.OUTBOUND,
        message_type=WhatsAppMessageType.TEXT,
        message_body=text,
        status=None,
        provider_timestamp=timezone.now(),
        raw_payload={"request": {"text": text, "preview_url": preview_url}},
        content_object=content_object,
    )

    try:
        resp = MetaClient(account).send_text(
            to_phone_e164=to_phone_e164,
            text=text,
            preview_url=preview_url,
        )
        wam_id = (resp.get("messages") or [{}])[0].get("id", "") or ""

        msg.wam_id = wam_id
        msg.status = MsgDeliveryStatus.SENT
        msg.raw_payload = {**(msg.raw_payload or {}), "send_response": resp}
        msg.save(update_fields=["wam_id", "status", "raw_payload"])
        return msg

    except MetaApiError as exc:
        msg.status = MsgDeliveryStatus.FAILED
        msg.raw_payload = {
            **(msg.raw_payload or {}),
            "error": {"payload": exc.payload, "response_text": exc.response_text, "status_code": exc.status_code},
        }
        msg.save(update_fields=["status", "raw_payload"])
        raise
