"""Meta WhatsApp template create/sync helpers (keeps views thin for Sonar)."""

from __future__ import annotations

import logging
import os
import tempfile
from pathlib import Path
from typing import Any

import requests
from django.conf import settings
from rest_framework.exceptions import ValidationError

from .models import WhatsAppTemplate
from .tasks import upload_media_to_meta_resumable

logger = logging.getLogger(__name__)
TEMP_UPLOAD_PREFIX = "wa_tpl_"
TEMP_UPLOAD_SUFFIX = ".upload"

STATUS_PENDING_APPROVAL = "Pending Approval"
STATUS_APPROVED = "Approved"
STATUS_REJECTED = "Rejected"

META_TEMPLATE_STATUS_MAP = {
    "PENDING": STATUS_PENDING_APPROVAL,
    "APPROVED": STATUS_APPROVED,
    "REJECTED": STATUS_REJECTED,
    "FLAGGED": STATUS_REJECTED,
    "DISABLED": STATUS_REJECTED,
    "PAUSED": STATUS_REJECTED,
}

MOCK_META_TEMPLATES = [
    {
        "id": "mock-sync-marketing-followup",
        "name": "marketing_followup",
        "category": "MARKETING",
        "language": "hi_IN",
        "status": "APPROVED",
        "components": [
            {
                "type": "BODY",
                "text": "Hello World\nWelcome and congratulations!! This message demonstrates your ability to send a WhatsApp message notification from the Cloud API.",
            }
        ],
    },
    {
        "id": "mock-sync-hello-world",
        "name": "hello_world",
        "category": "UTILITY",
        "language": "en_US",
        "status": "APPROVED",
        "components": [
            {
                "type": "BODY",
                "text": "Hello World\n\nWelcome and congratulations!! This message demonstrates your ability to send a WhatsApp message notification from the Cloud API, hosted by Meta. Thank you for taking the time to test with us.\n\nWhatsApp Business Platform sample message",
            }
        ],
    },
]


def map_meta_template_status(meta_status: str | None) -> str:
    return META_TEMPLATE_STATUS_MAP.get(str(meta_status or "").upper(), STATUS_PENDING_APPROVAL)


def _append_button_component(buttons: list[dict[str, Any]], btn_comp: dict[str, Any]) -> None:
    if btn_comp["buttons"]:
        buttons.append(btn_comp)


def _map_template_button(button: dict[str, Any]) -> dict[str, Any] | None:
    btn_type = button.get("type")
    if btn_type == "QUICK_REPLY":
        return {"type": "QUICK_REPLY", "text": button["text"]}
    if btn_type in {"PHONE_NUMBER", "VOICE_CALL"}:
        return {"type": "PHONE_NUMBER", "text": button["text"], "phone_number": button.get("phoneNumber", "")}
    if btn_type == "URL":
        return {"type": "URL", "text": button["text"], "url": button.get("urlValue", "")}
    if btn_type == "COPY_CODE":
        return {"type": "COPY_CODE", "example": button.get("offerCode", "CODE")}
    if btn_type in {"FLOW", "SHARE_CONTACT"}:
        return {"type": btn_type, "text": button["text"]}
    return None


def build_meta_template_components(data: dict[str, Any], request) -> list[dict[str, Any]]:
    components: list[dict[str, Any]] = []
    header_type = data.get("header_type")
    if header_type and header_type != "NONE":
        comp: dict[str, Any] = {"type": "HEADER", "format": header_type}
        if header_type == "TEXT":
            comp["text"] = data.get("header_content", "")
        elif header_type in {"IMAGE", "VIDEO", "DOCUMENT"}:
            comp.update(_build_media_header_example(data, request))
        components.append(comp)
    return _append_body_footer_buttons(data, components)


def _build_media_header_example(data: dict[str, Any], request) -> dict[str, Any]:
    if "file" not in request.FILES:
        header_content = data.get("header_content")
        if header_content:
            return {"example": {"header_handle": [header_content]}}
        return {}

    uploaded_file = request.FILES["file"]
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(
            delete=False,
            dir=tempfile.gettempdir(),
            prefix=TEMP_UPLOAD_PREFIX,
            suffix=TEMP_UPLOAD_SUFFIX,
        ) as tmp:
            tmp.write(uploaded_file.read())
            tmp_path = tmp.name
        handle = upload_media_to_meta_resumable(tmp_path, uploaded_file.content_type)
        if not handle:
            raise ValidationError("Failed to upload media sample to Meta.")
        return {"example": {"header_handle": [handle]}}
    except ValidationError:
        raise
    except Exception as exc:
        raise ValidationError(f"Error uploading media: {exc}") from exc
    finally:
        _cleanup_generated_temp_file(tmp_path)


def _cleanup_generated_temp_file(tmp_path: str | None) -> None:
    """Delete only application-generated local temp files for WhatsApp uploads."""
    if not tmp_path:
        return

    candidate = Path(tmp_path)
    temp_root = Path(tempfile.gettempdir()).resolve()
    resolved = candidate.resolve(strict=False)

    if (
        resolved.parent != temp_root
        or not resolved.name.startswith(TEMP_UPLOAD_PREFIX)
        or resolved.suffix != TEMP_UPLOAD_SUFFIX
    ):
        logger.warning("Refusing unsafe WhatsApp temp cleanup path=%s", tmp_path)
        return

    if not resolved.exists():
        return

    os.unlink(resolved)


def _append_body_footer_buttons(data: dict[str, Any], components: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if data.get("body"):
        body_comp: dict[str, Any] = {"type": "BODY", "text": data["body"]}
        if data.get("body_variables"):
            body_comp["example"] = {"body_text": [data["body_variables"]]}
        components.append(body_comp)

    if data.get("footer"):
        components.append({"type": "FOOTER", "text": data["footer"]})

    buttons = data.get("buttons") or []
    if buttons:
        btn_comp: dict[str, Any] = {"type": "BUTTONS", "buttons": []}
        for button in buttons:
            mapped = _map_template_button(button)
            if mapped:
                btn_comp["buttons"].append(mapped)
        _append_button_component(components, btn_comp)
    return components


def create_template_on_meta(data: dict[str, Any], request) -> tuple[str | None, str]:
    waba_id = getattr(settings, "WHATSAPP_WABA_ID", None)
    whatsapp_token = getattr(settings, "WHATSAPP_ACCESS_TOKEN", None)
    if not waba_id or not whatsapp_token:
        return None, "DRAFT"

    payload = {
        "name": data["name"],
        "language": data["language"],
        "category": data["category"],
        "components": build_meta_template_components(data, request),
    }
    url = f"https://graph.facebook.com/v19.0/{waba_id}/message_templates"
    response = requests.post(
        url,
        headers={"Authorization": f"Bearer {whatsapp_token}", "Content-Type": "application/json"},
        json=payload,
        timeout=30,
    )
    if not response.ok:
        resp_data = response.json() if response.content else {}
        logger.warning("meta_template_create_failed payload=%s response=%s", payload, resp_data)
        error_dict = resp_data.get("error", {})
        error_msg = error_dict.get("error_user_msg") or error_dict.get("message") or "Failed to create template on Meta API"
        raise ValidationError(error_msg)

    resp_data = response.json()
    return resp_data.get("id"), map_meta_template_status(resp_data.get("status", "PENDING"))


def fetch_meta_templates() -> tuple[list[dict[str, Any]], str | None]:
    waba_id = getattr(settings, "WHATSAPP_WABA_ID", None)
    whatsapp_token = getattr(settings, "WHATSAPP_ACCESS_TOKEN", None)
    if not waba_id or not whatsapp_token:
        logger.warning("WABA_ID or WHATSAPP_TOKEN not configured. Syncing local mock templates.")
        return MOCK_META_TEMPLATES, None

    url = f"https://graph.facebook.com/v19.0/{waba_id}/message_templates"
    response = requests.get(url, headers={"Authorization": f"Bearer {whatsapp_token}"}, timeout=30)
    data = response.json()
    if not response.ok or "data" not in data:
        return [], data.get("error", {}).get("message", "Failed to fetch templates")
    return data["data"], None


def _parse_sync_button(btn: dict[str, Any]) -> dict[str, Any] | None:
    btn_type = btn.get("type")
    if btn_type == "QUICK_REPLY":
        return {"type": "QUICK_REPLY", "text": btn.get("text")}
    if btn_type == "PHONE_NUMBER":
        return {"type": "PHONE", "text": btn.get("text"), "phoneNumber": btn.get("phone_number")}
    if btn_type == "URL":
        url_type = "DYNAMIC" if btn.get("example") else "STATIC"
        return {"type": "URL", "text": btn.get("text"), "urlValue": btn.get("url"), "urlType": url_type}
    return None


def _apply_meta_component(parsed: dict[str, Any], comp: dict[str, Any]) -> None:
    c_type = comp.get("type")
    if c_type == "HEADER":
        parsed["header_type"] = comp.get("format", "TEXT")
        parsed["header_content"] = comp.get("text", "")
        if not parsed["header_content"] and comp.get("example", {}).get("header_handle"):
            parsed["header_content"] = comp["example"]["header_handle"][0]
        return
    if c_type == "BODY":
        parsed["body_text"] = comp.get("text", "")
        return
    if c_type == "FOOTER":
        parsed["footer_text"] = comp.get("text", "")
        return
    if c_type != "BUTTONS":
        return
    for btn in comp.get("buttons", []):
        mapped = _parse_sync_button(btn)
        if mapped:
            parsed["buttons"].append(mapped)


def parse_meta_template_record(tpl: dict[str, Any]) -> dict[str, Any]:
    parsed = {
        "header_type": "NONE",
        "header_content": "",
        "body_text": "",
        "footer_text": "",
        "buttons": [],
    }
    for comp in tpl.get("components", []):
        _apply_meta_component(parsed, comp)
    return parsed


def _find_existing_template(tpl: dict[str, Any]) -> WhatsAppTemplate | None:
    existing = WhatsAppTemplate.objects.filter(meta_template_id=str(tpl["id"])).first()
    if existing:
        return existing
    return WhatsAppTemplate.objects.filter(name=tpl["name"], language=tpl["language"]).first()


def _create_template_from_meta(tpl: dict[str, Any], new_status: str) -> None:
    parsed = parse_meta_template_record(tpl)
    WhatsAppTemplate.objects.create(
        meta_template_id=str(tpl["id"]),
        name=tpl["name"],
        category=tpl.get("category", "MARKETING"),
        language=tpl["language"],
        language_name=tpl["language"],
        header_type=parsed["header_type"],
        header_content=parsed["header_content"],
        body=parsed["body_text"],
        footer=parsed["footer_text"],
        buttons=parsed["buttons"],
        status=new_status,
        is_deleted=False,
    )


def _update_template_from_meta(existing: WhatsAppTemplate, tpl: dict[str, Any], new_status: str) -> bool:
    updated = False
    meta_id = str(tpl["id"])
    if existing.meta_template_id != meta_id:
        existing.meta_template_id = meta_id
        updated = True
    if existing.status != new_status:
        existing.status = new_status
        updated = True
    if existing.is_deleted:
        existing.is_deleted = False
        updated = True
    if updated:
        existing.save()
    return updated


def sync_meta_templates(meta_templates: list[dict[str, Any]]) -> tuple[int, int]:
    synced_count = 0
    meta_template_ids: list[str] = []
    meta_template_names: list[str] = []

    for tpl in meta_templates:
        meta_template_ids.append(str(tpl["id"]))
        meta_template_names.append(tpl["name"])
        new_status = map_meta_template_status(tpl.get("status"))
        existing = _find_existing_template(tpl)
        if existing is None:
            _create_template_from_meta(tpl, new_status)
            synced_count += 1
            continue
        if _update_template_from_meta(existing, tpl, new_status):
            synced_count += 1

    deleted_count = _prune_stale_templates(meta_template_ids, meta_template_names)
    return synced_count, deleted_count


def _prune_stale_templates(meta_template_ids: list[str], meta_template_names: list[str]) -> int:
    deleted_count = 0
    for local_tpl in WhatsAppTemplate.objects.filter(is_deleted=False):
        if local_tpl.meta_template_id:
            should_delete = local_tpl.meta_template_id not in meta_template_ids
        else:
            should_delete = local_tpl.name not in meta_template_names
        if should_delete:
            local_tpl.is_deleted = True
            local_tpl.save(update_fields=["is_deleted"])
            deleted_count += 1
    return deleted_count
