import copy
import logging
import mimetypes
import os
import uuid
from types import SimpleNamespace

import requests
from celery import shared_task
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import transaction
from django.utils import timezone
from datetime import timedelta

from apps.candidates.models import Candidate
from apps.authentication.helpers import safe_delete_file

from .meta_helpers import (
    apply_meta_send_response,
    begin_outbound_message,
    broadcast_chat_message,
    broadcast_message_status,
    build_attachment_preview_url,
    build_template_header_component,
    build_template_preview_content,
    handle_send_max_retries,
    mark_message_failed,
    messages_api_url,
    meta_json_headers,
    require_credentials,
    upload_message_attachment_to_meta,
)
from .models import WhatsAppContact, WhatsAppConversation, WhatsAppMessage, WhatsAppTemplate

logger = logging.getLogger(__name__)


def _send_meta_payload(msg, phone_number_id, access_token, payload, api_version="v17.0"):
    url = messages_api_url(phone_number_id, version=api_version)
    import json
    logger.info(f"Sending Meta payload: {json.dumps(payload, indent=2)}")
    response = requests.post(url, headers=meta_json_headers(access_token), json=payload)
    apply_meta_send_response(msg, response, response.json())


@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=True, max_retries=3)
def send_whatsapp_template(self, message_id, template_name, language_code, components):
    """Send a WhatsApp template message using Meta Cloud API."""
    try:
        msg = begin_outbound_message(message_id)
        if msg is None:
            return
        contact = msg.contact

        credentials = require_credentials(msg)
        if credentials is None:
            return
        phone_number_id, access_token = credentials

        payload = {
            "messaging_product": "whatsapp",
            "to": contact.phone_number.replace("+", ""),
            "type": "template",
            "template": {
                "name": template_name,
                "language": {"code": language_code},
                "components": components,
            },
        }

        has_media_header = any(component.get("type") == "header" for component in components)
        if msg.attachment and not has_media_header:
            upload_result, error_msg = upload_message_attachment_to_meta(msg, phone_number_id, access_token)
            if upload_result is None:
                mark_message_failed(msg, error_msg or "Failed to upload media for template")
                broadcast_message_status(msg)
                return

            header_component = build_template_header_component(
                upload_result["id"],
                upload_result["component_type"],
                msg.attachment_name if upload_result["component_type"] == "document" else None,
            )
            components.insert(0, header_component)
            payload["template"]["components"] = components

        _send_meta_payload(msg, phone_number_id, access_token, payload)
    except Exception as exc:
        logger.error("Error sending WhatsApp template: %s", exc)
        handle_send_max_retries(self, message_id, exc, "send_whatsapp_template")
        raise


@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=True, max_retries=3)
def send_whatsapp_text(self, message_id, text_content):
    """Send a regular WhatsApp text message."""
    try:
        msg = begin_outbound_message(message_id)
        if msg is None:
            return
        contact = msg.contact

        credentials = require_credentials(msg)
        if credentials is None:
            return
        phone_number_id, access_token = credentials

        payload = {
            "messaging_product": "whatsapp",
            "to": contact.phone_number,
            "type": "text",
            "text": {"body": text_content},
        }
        if msg.reply_to and msg.reply_to.message_id and not msg.reply_to.message_id.startswith("temp_"):
            payload["context"] = {"message_id": msg.reply_to.message_id}

        _send_meta_payload(msg, phone_number_id, access_token, payload)
    except Exception as exc:
        logger.error("Error sending WhatsApp text: %s", exc)
        handle_send_max_retries(self, message_id, exc, "send_whatsapp_text")
        raise


@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=True, max_retries=3)
def send_whatsapp_media(self, message_id):
    """Send a media attachment via WhatsApp API."""
    try:
        msg = begin_outbound_message(message_id)
        if msg is None:
            return
        contact = msg.contact

        credentials = require_credentials(msg)
        if credentials is None:
            return
        phone_number_id, access_token = credentials

        if not msg.attachment:
            mark_message_failed(msg, "No attachment found for this message.")
            broadcast_message_status(msg)
            return

        upload_result, error_msg = upload_message_attachment_to_meta(msg, phone_number_id, access_token)
        if upload_result is None:
            mark_message_failed(msg, error_msg or "Failed to upload media to Meta")
            broadcast_message_status(msg)
            return

        payload = {
            "messaging_product": "whatsapp",
            "to": contact.phone_number,
            "type": msg.message_type,
        }
        media_object = {"id": upload_result["id"]}
        if msg.message_type == "document" and msg.attachment_name:
            media_object["filename"] = msg.attachment_name
        if msg.content and not msg.content.startswith(f"Sent {msg.message_type}:"):
            media_object["caption"] = msg.content
        payload[msg.message_type] = media_object
        if msg.reply_to and msg.reply_to.message_id and not msg.reply_to.message_id.startswith("temp_"):
            payload["context"] = {"message_id": msg.reply_to.message_id}

        _send_meta_payload(msg, phone_number_id, access_token, payload)
    except Exception as exc:
        logger.error("Error sending WhatsApp media: %s", exc)
        handle_send_max_retries(self, message_id, exc, "send_whatsapp_media")
        raise


@shared_task
def process_whatsapp_webhook(payload):
    """Process incoming Meta WhatsApp webhook payload."""
    try:
        if "entry" not in payload:
            return
        for entry in payload["entry"]:
            for change in entry.get("changes", []):
                _dispatch_webhook_change(change)
    except Exception as exc:
        logger.error("Error processing WhatsApp webhook: %s", exc)


def _dispatch_webhook_change(change: dict) -> None:
    value = change.get("value", {})
    for message in value.get("messages", []):
        process_incoming_message(value, message)
    for status in value.get("statuses", []):
        process_message_status(status)
    if change.get("field") == "message_template_status_update":
        process_template_status(value)


def _parse_incoming_message_content(message_data: dict) -> tuple[str, str | None, str]:
    msg_type = message_data.get("type", "text")
    if msg_type == "text":
        return message_data.get("text", {}).get("body", ""), None, ""
    if msg_type == "button":
        return message_data.get("button", {}).get("text", ""), None, ""
    if msg_type == "interactive":
        return _parse_interactive_content(message_data.get("interactive", {})), None, ""

    media_block = message_data.get(msg_type, {})
    media_id = media_block.get("id")
    mime_type = media_block.get("mime_type", "")
    caption = media_block.get("caption", "")
    content = caption if caption else f"[{msg_type} message]"
    return content, media_id, mime_type


def _parse_interactive_content(interactive: dict) -> str:
    interactive_type = interactive.get("type")
    if interactive_type == "button_reply":
        return interactive.get("button_reply", {}).get("title", "")
    if interactive_type == "list_reply":
        return interactive.get("list_reply", {}).get("title", "")
    return ""


def process_incoming_message(value, message_data):
    contacts = value.get("contacts", [])
    contact_name = contacts[0].get("profile", {}).get("name", "Unknown") if contacts else "Unknown"

    phone_number = message_data.get("from")
    message_id = message_data.get("id")
    msg_type = message_data.get("type", "text")
    content, media_id, mime_type = _parse_incoming_message_content(message_data)

    context_data = message_data.get("context", {})
    context_msg_id = context_data.get("id")
    reply_to_msg = None
    if context_msg_id:
        reply_to_msg = WhatsAppMessage.objects.filter(message_id=context_msg_id).first()

    with transaction.atomic():
        clean_phone = "".join(filter(str.isdigit, str(phone_number)))
        contact, _ = WhatsAppContact.objects.get_or_create(
            phone_number=clean_phone,
            defaults={"name": contact_name},
        )
        if contact.name != contact_name and contact_name != "Unknown":
            contact.name = contact_name
        contact.unread += 1
        contact.save()

        defaults = {
            "contact": contact,
            "direction": "inbound",
            "message_type": msg_type,
            "content": content,
            "status": "received",
        }
        if reply_to_msg:
            defaults["reply_to"] = reply_to_msg

        msg, created = WhatsAppMessage.objects.get_or_create(
            message_id=message_id,
            defaults=defaults,
        )

        if not created and reply_to_msg and not msg.reply_to:
            msg.reply_to = reply_to_msg
            msg.save(update_fields=["reply_to"])

        if created and msg_type in ["image", "document", "video", "audio", "sticker"] and media_id:
            download_whatsapp_media.delay(msg.id, media_id, mime_type)
        if created:
            now = timezone.now()
            conversation, _ = WhatsAppConversation.objects.get_or_create(contact=contact)
            conversation.last_inbound_at = now
            conversation.conversation_expires_at = now + timedelta(hours=24)
            conversation.save()
            broadcast_chat_message(contact.id, msg)


def process_message_status(status_data):
    message_id = status_data.get("id")
    status = status_data.get("status")
    conversation = status_data.get("conversation", {})
    pricing = status_data.get("pricing", {})

    try:
        msg = WhatsAppMessage.objects.get(message_id=message_id)
        if msg.status == status:
            logger.info("Duplicate webhook status '%s' for message %s ignored.", status, message_id)
            return

        msg.status = status
        conversation_id = conversation.get("id")
        conversation_category = pricing.get("category")
        if conversation_id:
            msg.conversation_id = conversation_id
        if conversation_category:
            msg.conversation_category = conversation_category
        if status == "failed":
            errors = status_data.get("errors", [])
            if errors:
                msg.error_reason = errors[0].get("message", "Unknown error")
        msg.save()
        broadcast_message_status(msg)
    except WhatsAppMessage.DoesNotExist:
        logger.warning("Status update for unknown message: %s", message_id)


def process_template_status(status_data):
    template_name = status_data.get("message_template_name")
    event = status_data.get("event")
    language = status_data.get("message_template_language")
    if not template_name or not event:
        return
    try:
        templates = WhatsAppTemplate.objects.filter(name=template_name)
        if language:
            templates = templates.filter(language=language)
        for template in templates:
            template.status = event
            template.save()
    except Exception as exc:
        logger.error("Error updating template status: %s", exc)


@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=True, max_retries=3)
def download_whatsapp_media(self, message_id, media_id, mime_type):
    try:
        msg = WhatsAppMessage.objects.get(id=message_id)
        access_token = getattr(settings, "WHATSAPP_ACCESS_TOKEN", None)
        if not access_token:
            return

        url_res = requests.get(
            f"https://graph.facebook.com/v19.0/{media_id}",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if not url_res.ok:
            logger.error("Failed to get media URL for %s", media_id)
            return

        media_url = url_res.json().get("url")
        if not media_url:
            return

        media_res = requests.get(media_url, headers={"Authorization": f"Bearer {access_token}"})
        if not media_res.ok:
            return

        ext = mimetypes.guess_extension(mime_type) or ".bin"
        file_name = f"{media_id}{ext}"
        msg.attachment.save(file_name, ContentFile(media_res.content), save=True)
        msg.attachment_name = file_name
        msg.save()
        broadcast_chat_message(
            msg.contact.id,
            msg,
            attachment_url=build_attachment_preview_url(msg.attachment),
            attachment_name=msg.attachment_name,
        )
    except Exception as exc:
        logger.error("Error downloading media: %s", exc)
        raise


@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=True, max_retries=3)
def send_whatsapp_interactive(self, message_id, interactive_data):
    try:
        msg = begin_outbound_message(message_id)
        if msg is None:
            return
        contact = msg.contact

        credentials = require_credentials(msg)
        if credentials is None:
            return
        phone_number_id, access_token = credentials

        payload = {
            "messaging_product": "whatsapp",
            "to": contact.phone_number,
            "type": "interactive",
            "interactive": interactive_data,
        }
        _send_meta_payload(msg, phone_number_id, access_token, payload, api_version="v19.0")
    except Exception as exc:
        logger.error("Error sending interactive message: %s", exc)
        raise


def upload_media_to_meta_resumable(file_path, mime_type):
    """Upload a file to Meta using the Resumable Upload API."""
    app_id = getattr(settings, "FACEBOOK_APP_ID", None) or getattr(settings, "WHATSAPP_WABA_ID", None)
    whatsapp_token = getattr(settings, "WHATSAPP_ACCESS_TOKEN", None) or getattr(settings, "WHATSAPP_TOKEN", None)
    if not app_id or not whatsapp_token:
        logger.error("Missing FACEBOOK_APP_ID or WHATSAPP_ACCESS_TOKEN for media upload.")
        return None

    file_size = os.path.getsize(file_path)
    session_url = f"https://graph.facebook.com/v19.0/{app_id}/uploads"
    params = {
        "file_length": file_size,
        "file_type": mime_type,
        "access_token": whatsapp_token,
    }
    try:
        session_res = requests.post(session_url, params=params)
        if not session_res.ok:
            logger.error("Failed to create upload session: %s", session_res.text)
            return None

        session_id = session_res.json().get("id")
        if not session_id:
            return None

        upload_url = f"https://graph.facebook.com/v19.0/{session_id}"
        headers = {"Authorization": f"OAuth {whatsapp_token}", "file_offset": "0"}
        with open(file_path, "rb") as upload_file:
            upload_res = requests.post(upload_url, headers=headers, data=upload_file)
        if not upload_res.ok:
            logger.error("Failed to upload file data: %s", upload_res.text)
            return None
        return upload_res.json().get("h")
    except Exception as exc:
        logger.error("Error in resumable upload: %s", exc)
        return None


def _apply_candidate_placeholder(text_val: str, candidate) -> str:
    replacements = (
        ("{first_name}", candidate.full_name.split(" ")[0] if candidate.full_name else "Candidate"),
        ("{full_name}", candidate.full_name or "Candidate"),
        ("{company}", candidate.company.name if candidate.company else "your company"),
        ("{email}", candidate.email or ""),
    )
    for token, value in replacements:
        if token in text_val:
            text_val = text_val.replace(token, value)
    return text_val


def _replace_candidate_placeholders(components, candidate):
    candidate_components = copy.deepcopy(components) if components else []
    for comp in candidate_components:
        if comp.get("type") != "body":
            continue
        for param in comp.get("parameters", []):
            if param.get("type") != "text" or not param.get("text"):
                continue
            param["text"] = _apply_candidate_placeholder(param["text"], candidate)
    return candidate_components


@shared_task
def process_bulk_whatsapp_messages(
    candidate_ids,
    template_name,
    language_code,
    components,
    temp_file_path=None,
    temp_file_name=None,
):
    """Process bulk sending of WhatsApp templates to a list of candidates."""
    file_content = None
    if temp_file_path and default_storage.exists(temp_file_path):
        with default_storage.open(temp_file_path, "rb") as temp_file:
            file_content = temp_file.read()

    candidates = Candidate.objects.filter(id__in=candidate_ids)
    for candidate in candidates:
        if not candidate.phone:
            continue

        phone_str = str(candidate.phone).replace("+", "")
        contact, _ = WhatsAppContact.objects.get_or_create(
            phone_number=phone_str,
            defaults={"name": candidate.full_name},
        )

        candidate_components = _replace_candidate_placeholders(components, candidate)
        content_text = build_template_preview_content(template_name, language_code, candidate_components)

        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id=str(uuid.uuid4()),
            direction="outbound",
            message_type="template",
            status="queued",
            content=content_text,
        )
        if file_content and temp_file_name:
            msg.attachment.save(temp_file_name, ContentFile(file_content), save=False)
            msg.attachment_name = temp_file_name
        msg.save()

        send_whatsapp_template.delay(msg.id, template_name, language_code, candidate_components)

    if temp_file_path and default_storage.exists(temp_file_path):
        safe_delete_file(SimpleNamespace(name=temp_file_path, storage=default_storage))
