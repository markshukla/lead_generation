"""Shared Meta WhatsApp API and messaging helpers."""

from __future__ import annotations

import json
import logging
import mimetypes
from typing import Any

import requests
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings

from .models import WhatsAppMessage, WhatsAppTemplate

logger = logging.getLogger(__name__)

META_SUCCESS_STATUSES = (200, 201)


def build_attachment_preview_url(attachment, request=None):
    """Return a client-facing preview/download URL via the shared storage helper."""
    if not attachment:
        return None
    from core.s3_helper import build_private_file_url

    return build_private_file_url(attachment, request=request)


def contact_group_name(contact_id) -> str:
    return f"whatsapp_{contact_id}"


def safe_group_send(group_name: str, message: dict) -> None:
    try:
        channel_layer = get_channel_layer()
        if channel_layer is None:
            return
        async_to_sync(channel_layer.group_send)(group_name, message)
    except Exception:
        logger.exception("whatsapp_channel_broadcast_failed group=%s", group_name)


def get_whatsapp_credentials() -> tuple[str | None, str | None]:
    phone_number_id = getattr(settings, "WHATSAPP_PHONE_NUMBER_ID", None)
    access_token = getattr(settings, "WHATSAPP_ACCESS_TOKEN", None)
    return phone_number_id, access_token


def messages_api_url(phone_number_id: str, version: str = "v17.0") -> str:
    return f"https://graph.facebook.com/{version}/{phone_number_id}/messages"


def media_api_url(phone_number_id: str, version: str = "v17.0") -> str:
    return f"https://graph.facebook.com/{version}/{phone_number_id}/media"


def meta_json_headers(access_token: str) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }


def resolve_mime_type(filename: str, content_type: str | None = None) -> str:
    mime_type = content_type or mimetypes.guess_type(filename)[0]
    if not mime_type:
        return "application/octet-stream"
    if mime_type.startswith("text/") and mime_type != "text/plain":
        return "text/plain"
    return mime_type


def media_component_type_for_mime(mime_type: str) -> str:
    if mime_type.startswith("image/"):
        return "image"
    if mime_type.startswith("video/"):
        return "video"
    return "document"


def mark_message_failed(msg: WhatsAppMessage, error_reason: str) -> None:
    msg.status = "failed"
    msg.error_reason = error_reason
    msg.save()


def broadcast_message_status(msg: WhatsAppMessage) -> None:
    safe_group_send(
        contact_group_name(msg.contact_id),
        {
            "type": "message_status_update",
            "message": {
                "id": msg.id,
                "contact": msg.contact_id,
                "message_id": msg.message_id,
                "status": msg.status,
                "error_reason": msg.error_reason,
            },
        },
    )


def apply_meta_send_response(msg: WhatsAppMessage, response, response_data: dict) -> None:
    if response.status_code in META_SUCCESS_STATUSES:
        meta_message_id = response_data.get("messages", [{}])[0].get("id")
        if meta_message_id:
            msg.message_id = meta_message_id
        msg.status = "sent"
        msg.error_reason = ""
    else:
        error_msg = response_data.get("error", {}).get("message", "Unknown error")
        mark_message_failed(msg, error_msg)
        logger.error("Meta API Error: %s", error_msg)
        broadcast_message_status(msg)
        return
    msg.save()
    broadcast_message_status(msg)


def begin_outbound_message(message_id: int) -> WhatsAppMessage | None:
    try:
        msg = WhatsAppMessage.objects.get(id=message_id)
    except WhatsAppMessage.DoesNotExist:
        logger.error("WhatsAppMessage %s not found.", message_id)
        return None
    msg.status = "processing"
    msg.save(update_fields=["status"])
    return msg


def require_credentials(msg: WhatsAppMessage) -> tuple[str, str] | None:
    phone_number_id, access_token = get_whatsapp_credentials()
    if not phone_number_id or not access_token:
        mark_message_failed(msg, "WhatsApp API credentials not configured.")
        broadcast_message_status(msg)
        return None
    return phone_number_id, access_token


def handle_send_max_retries(task, message_id: int, error: Exception, log_label: str) -> None:
    if task.request.retries != task.max_retries:
        return
    try:
        msg = WhatsAppMessage.objects.get(id=message_id)
        mark_message_failed(msg, f"Max retries reached. Last error: {error}")
        broadcast_message_status(msg)
    except Exception:
        logger.exception("%s_max_retries_cleanup_failed message_id=%s", log_label, message_id)


def upload_bytes_to_meta(
    phone_number_id: str,
    access_token: str,
    file_bytes: bytes,
    filename: str,
    mime_type: str | None = None,
) -> tuple[dict[str, Any] | None, str | None]:
    resolved_mime = resolve_mime_type(filename, mime_type)
    media_url = media_api_url(phone_number_id)
    files = {"file": (filename, file_bytes, resolved_mime)}
    media_payload = {"messaging_product": (None, "whatsapp")}
    upload_response = requests.post(
        media_url,
        headers={"Authorization": f"Bearer {access_token}"},
        data=media_payload,
        files=files,
    )
    upload_data = upload_response.json()
    if upload_response.status_code not in META_SUCCESS_STATUSES or "id" not in upload_data:
        error_msg = upload_data.get("error", {}).get("message", "Failed to upload media to Meta")
        return None, error_msg
    return {
        "id": upload_data["id"],
        "mime_type": resolved_mime,
        "component_type": media_component_type_for_mime(resolved_mime),
    }, None


def upload_message_attachment_to_meta(
    msg: WhatsAppMessage,
    phone_number_id: str,
    access_token: str,
) -> tuple[dict[str, Any] | None, str | None]:
    filename = msg.attachment_name or msg.attachment.name or "file"
    with msg.attachment.open("rb") as attachment_file:
        file_bytes = attachment_file.read()
    return upload_bytes_to_meta(phone_number_id, access_token, file_bytes, filename)


def build_template_header_component(
    meta_media_id: str,
    media_component_type: str,
    filename: str | None = None,
) -> dict[str, Any]:
    header_component: dict[str, Any] = {
        "type": "header",
        "parameters": [
            {
                "type": media_component_type,
                media_component_type: {"id": meta_media_id},
            }
        ],
    }
    if media_component_type == "document" and filename:
        header_component["parameters"][0][media_component_type]["filename"] = filename
    return header_component


def _apply_body_placeholders(body_text: str, components: list[dict[str, Any]] | None) -> str:
    for comp in components or []:
        if comp.get("type") != "body":
            continue
        for index, param in enumerate(comp.get("parameters", [])):
            param_name = param.get("parameter_name") or str(index + 1)
            placeholder = f"{{{{{param_name}}}}}"
            body_text = body_text.replace(placeholder, str(param.get("text", "")))
    return body_text


def _normalize_template_buttons(raw_buttons) -> list[dict[str, Any]]:
    if isinstance(raw_buttons, list):
        return raw_buttons
    return json.loads(raw_buttons)


def _append_button_preview_lines(full_text: list[str], buttons: list[dict[str, Any]]) -> None:
    button_labels = [f"[{btn.get('text', '')}]" for btn in buttons if btn.get("text")]
    if button_labels:
        full_text.append(" ".join(button_labels))
    for btn in buttons:
        if btn.get("type") == "URL":
            full_text.append(f"🔗 {btn.get('text')}: {btn.get('urlValue', btn.get('url', ''))}")
        elif btn.get("type") in ["PHONE", "PHONE_NUMBER"]:
            full_text.append(
                f"📞 {btn.get('text')}: {btn.get('phoneNumber', btn.get('phone_number', ''))}"
            )


def build_template_preview_content(
    template_name: str,
    language: str,
    components: list[dict[str, Any]] | None,
) -> str:
    content_text = f"Template: {template_name}"
    try:
        template_obj = WhatsAppTemplate.objects.filter(name=template_name, language=language).first()
        if not template_obj:
            template_obj = WhatsAppTemplate.objects.filter(name=template_name).first()
        if not template_obj or not template_obj.body:
            return content_text

        body_text = _apply_body_placeholders(template_obj.body, components)
        full_text: list[str] = []
        if template_obj.header_content and template_obj.header_type == "TEXT":
            full_text.append(f"*{template_obj.header_content}*")
        full_text.append(body_text)
        if template_obj.footer:
            full_text.append(f"_{template_obj.footer}_")

        if template_obj.buttons:
            try:
                _append_button_preview_lines(full_text, _normalize_template_buttons(template_obj.buttons))
            except (TypeError, json.JSONDecodeError):
                pass

        return "\n\n".join(full_text)
    except Exception as exc:
        logger.error("Error resolving template preview: %s", exc)
        return content_text


def chat_message_payload(msg: WhatsAppMessage, **extra_fields) -> dict[str, Any]:
    payload = {
        "id": msg.id,
        "message_id": msg.message_id,
        "direction": msg.direction,
        "type": msg.message_type,
        "content": msg.content,
        "status": msg.status,
        "created_at": msg.created_at.isoformat() if msg.created_at else None,
    }
    if getattr(msg, 'reply_to_id', None) and msg.reply_to:
        sender_name = "You" if msg.reply_to.direction == 'outbound' else msg.reply_to.contact.name
        payload["quoted_message"] = {
            "id": msg.reply_to.id,
            "content": msg.reply_to.content or msg.reply_to.attachment_name or "Media",
            "sender_name": sender_name,
            "direction": msg.reply_to.direction,
        }
    payload.update(extra_fields)
    return payload


def broadcast_chat_message(contact_id, msg: WhatsAppMessage, **extra_fields) -> None:
    safe_group_send(
        contact_group_name(contact_id),
        {
            "type": "chat_message",
            "message": chat_message_payload(msg, **extra_fields),
        },
    )


def parse_json_form_field(raw_value, default):
    if isinstance(raw_value, str):
        try:
            return json.loads(raw_value)
        except json.JSONDecodeError:
            return default
    return raw_value if raw_value is not None else default
