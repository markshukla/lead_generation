import os
import re
import uuid
import base64
import mimetypes
import requests
from html import unescape
from ipaddress import ip_address as _ip_address

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage

from core.storage_paths import build_dated_storage_path


# -----------------------------
# Recipients helpers
# -----------------------------
def extract_recipients(recipients):
    """
    Extract email addresses from recipient list.
    Accepts list of dicts with `emailAddress` key or list of email strings.
    """
    emails = []
    for recipient in recipients or []:
        address = None
        if isinstance(recipient, dict):
            address = recipient.get("emailAddress", {}).get("address")
        elif isinstance(recipient, str):
            address = recipient.strip()
        if address:
            emails.append(address)
    return emails


def extract_bcc_from_headers(headers):
    """
    Extract Bcc emails from headers (best-effort).
    """
    if not headers:
        return []
    for h in headers:
        name = (h.get("name") or "").lower()
        value = h.get("value") or ""
        if name == "bcc" and value:
            emails = re.findall(r"[\w\.-]+@[\w\.-]+", value)
            if emails:
                return emails
            return [e.strip() for e in value.split(",") if e.strip()]
    return []


def extract_all_recipients(email_data):
    """
    Returns tuple of (to_list, cc_list, bcc_list)
    """
    to_list = extract_recipients(email_data.get("toRecipients"))
    cc_list = extract_recipients(email_data.get("ccRecipients"))
    bcc_list = extract_bcc_from_headers(email_data.get("internetMessageHeaders"))
    return to_list, cc_list, bcc_list


# -----------------------------
# Email body helpers
# -----------------------------
def html_to_text(html):
    if not html:
        return ""
    text = re.sub(r"<script.*?>.*?</script>", "", html, flags=re.S | re.I)
    text = re.sub(r"<style.*?>.*?</style>", "", text, flags=re.S | re.I)
    text = re.sub(r"<[^>]+>", "", text)
    text = unescape(text)
    return " ".join(part.strip() for part in text.splitlines() if part.strip())


def strip_quoted_text(text):
    if not text:
        return ""
    txt = text.replace("\r\n", "\n")
    markers = [
        r"^[-]{2,}\s*Original Message\s*[-]{2,}",
        r"^-----Original Message-----",
        r"^On\s.+?wrote:",
        r"^From:\s.+\nTo:\s.+\n",
        r"^Subject:\s.+\nDate:\s.+\n",
    ]
    for p in markers:
        m = re.search(p, txt, flags=re.IGNORECASE | re.MULTILINE)
        if m:
            return txt[: m.start()].strip()
    lines = [ln for ln in txt.split("\n") if not ln.strip().startswith(">")]
    txt = "\n".join(lines).strip()
    txt = re.split(r"(?m)^--\s*$", txt)[0].strip()
    return txt


def get_email_body_text(email_data, max_length=5000):
    body = email_data.get("body") or {}
    content = body.get("content") or ""
    text = html_to_text(content)
    text = strip_quoted_text(text)
    return text[:max_length]


# -----------------------------
# Attachments helpers
# -----------------------------
def clean_filename(name, ext=""):
    name = name or "attachment"
    name = os.path.basename(name)
    name = re.sub(r"[^a-zA-Z0-9._-]", "_", name)
    if ext and not name.lower().endswith(ext.lower()):
        name = f"{os.path.splitext(name)[0]}{ext}"
    return name


def process_attachments(attachments_data, message_id=None, pdf_only=False):
    attachments = []
    for att in attachments_data or []:
        att_id = att.get("id") or str(uuid.uuid4())
        raw_name = att.get("name") or att.get("fileName") or "attachment"
        size = att.get("size", 0)
        stored_path = None
        file_bytes = None

        if att.get("contentBytes"):
            try:
                file_bytes = base64.b64decode(att["contentBytes"])
            except Exception:
                continue
        elif att.get("@odata.mediaDownloadUrl") or att.get("contentLocation"):
            try:
                url = att.get("@odata.mediaDownloadUrl") or att.get("contentLocation")
                r = requests.get(url, timeout=15)
                if r.status_code == 200:
                    file_bytes = r.content
            except Exception:
                continue

        if not file_bytes:
            continue

        ext_guess = os.path.splitext(raw_name)[1]
        mime = mimetypes.guess_type(raw_name)[0] or "application/octet-stream"
        if not ext_guess:
            ext_guess = mimetypes.guess_extension(mime) or ""
        filename = clean_filename(raw_name, ext_guess)

        path = build_dated_storage_path("email_attachments", filename, middle_segment=message_id)
        try:
            saved_name = default_storage.save(path, ContentFile(file_bytes))
            stored_path = default_storage.url(saved_name) if hasattr(default_storage, "url") else saved_name
        except Exception:
            stored_path = None

        if pdf_only and mime != "application/pdf":
            continue

        attachments.append({
            "id": att_id,
            "name": filename,
            "content_type": mime,
            "size": size,
            "stored_path": stored_path,
            "is_pdf": mime == "application/pdf",
            "is_inline": att.get("isInline", False),
        })
    return attachments


def has_attachments(attachments_list):
    for att in attachments_list or []:
        if att.get("contentBytes"):
            return True
        stored_path = att.get("stored_path")
        if stored_path:
            if str(stored_path).startswith(("http://", "https://", "s3://")):
                return True
            local_path = stored_path
            if stored_path.startswith("/media/"):
                local_path = stored_path.replace("/media/", "")
            if default_storage.exists(local_path):
                return True
            if os.path.exists(local_path):
                return True
    return False


# -----------------------------
# IP & Geo helpers
# -----------------------------
def safe_ip(value):
    try:
        return str(_ip_address(value))
    except Exception:
        return None


def extract_ip_and_location(headers):
    if not headers:
        return None, None
    ip = None
    location = None
    for h in headers:
        name = (h.get("name") or "").lower()
        value = h.get("value") or h.get("Value") or ""
        if not value:
            continue
        if name in ("x-originating-ip", "x-originatingip"):
            m = re.search(r"(\d{1,3}(?:\.\d{1,3}){3})", value)
            if m:
                ip = m.group(1)
        if name == "x-forwarded-for" and not ip:
            parts = [p.strip() for p in value.split(",") if p.strip()]
            for p in parts:
                m_v4 = re.search(r"(\d{1,3}(?:\.\d{1,3}){3})", p)
                if m_v4:
                    ip = m_v4.group(1)
                    break
        if name == "received":
            m_host = re.search(r"from\s+([^\s\(]+)", value)
            if m_host and not location:
                location = m_host.group(1)
            m_ip = re.search(r"(\d{1,3}(?:\.\d{1,3}){3})", value)
            if m_ip and not ip:
                ip = m_ip.group(1)

        if ip and location:
            break
    return ip, location


def resolve_geo(ip_address):
    if not ip_address:
        return None
    try:
        url = f"http://ip-api.com/json/{ip_address}"
        response = requests.get(url, timeout=5)
        data = response.json()
        if data.get("status") == "success":
            return {
                "country": data.get("country"),
                "region": data.get("regionName"),
                "city": data.get("city"),
                "postal": data.get("zip"),
                "latitude": data.get("lat"),
                "longitude": data.get("lon"),
                "timezone": data.get("timezone"),
            }
    except Exception:
        return None
    return None


def extract_company_name(email, name=""):
    domain = email.split("@")[1] if "@" in email else ""
    if domain:
        company = domain.split(".")[0].capitalize()
        return f"{company} Company"
    return "Email Contact"
