import re
import base64
from html import unescape
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
import requests
import uuid


# -----------------------------
# Email parsing helpers
# -----------------------------

def extract_recipients(recipients):
    """
    Extract email addresses from recipient list.
    Accepts:
      - list of dicts with `emailAddress` key
      - list of email strings
    Returns: list of email strings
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
    Extract Bcc emails from email headers (best-effort).
    Looks for header 'Bcc' and parses addresses.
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
            return [e.strip() for e in value.split(',') if e.strip()]
    return []


def html_to_text(html):
    """
    Rudimentary HTML → text conversion:
    strips script/style tags, remaining HTML tags, unescapes HTML entities.
    """
    if not html:
        return ""


    text = re.sub(r"<script.*?>.*?</script>", "", html, flags=re.S | re.I)
    text = re.sub(r"<style.*?>.*?</style>", "", text, flags=re.S | re.I)

    text = re.sub(r"<[^>]+>", "", text)
    text = unescape(text)
    return " ".join(part.strip() for part in text.splitlines() if part.strip())


def strip_quoted_text(text):
    """
    Remove common forwarded/replied blocks and signatures from email text.
    """
    if not text:
        return ""
    txt = text.replace('\r\n', '\n')

   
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
            return txt[:m.start()].strip()

    lines = [ln for ln in txt.split('\n') if not ln.strip().startswith('>')]
    txt = '\n'.join(lines).strip()
   
    txt = re.split(r"(?m)^--\s*$", txt)[0].strip()

    return txt


# -----------------------------
# Attachments helpers
# -----------------------------

def process_attachments(attachments_data, message_id=None):
    """
    Extract attachment metadata and optionally save content.
    Returns list of dicts with metadata and stored_path if saved.
    """
    attachments = []
    for att in attachments_data or []:
        att_id = att.get("id") or str(uuid.uuid4())
        att_name = att.get("name") or att.get("fileName") or "attachment"
        att_content_type = att.get("contentType") or ""
        size = att.get("size", 0)
        stored_path = None

        # Prefer inline/base64 content
        content_bytes = att.get("contentBytes")
        if content_bytes:
            try:
                data = base64.b64decode(content_bytes)
                path = f"email_attachments/{message_id}/{att_id}_{att_name}"
                saved_name = default_storage.save(path, ContentFile(data))
                stored_path = default_storage.url(saved_name) if hasattr(default_storage, "url") else saved_name
            except Exception:
                pass  

        
        elif att.get("@odata.mediaDownloadUrl") or att.get("contentLocation"):
            url = att.get("@odata.mediaDownloadUrl") or att.get("contentLocation")
            try:
                r = requests.get(url, timeout=10)
                if r.status_code == 200:
                    path = f"email_attachments/{message_id}/{att_id}_{att_name}"
                    saved_name = default_storage.save(path, ContentFile(r.content))
                    stored_path = default_storage.url(saved_name) if hasattr(default_storage, "url") else saved_name
            except Exception:
                pass  
        attachments.append({
            "id": att_id,
            "name": att_name,
            "content_type": att_content_type,
            "size": size,
            "is_inline": att.get("isInline", False),
            "attachment_type": att.get("@odata.type", att.get("attachmentType", "")),
            "stored_path": stored_path,
        })

    return attachments


# -----------------------------
# IP & Geo helpers
# -----------------------------

def extract_ip_and_location(headers):
    """
    Extract originating IP and location from headers.
    Returns (ip_address, location)
    """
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
            parts = [p.strip() for p in value.split(',') if p.strip()]
            for p in parts:
                m_v4 = re.search(r"(\d{1,3}(?:\.\d{1,3}){3})", p)
                if m_v4:
                    ip = m_v4.group(1)
                    break
                m_v6 = re.search(r"([0-9a-fA-F:]{3,})", p)
                if m_v6:
                    ip = m_v6.group(1)
                    break

        if name == "received":
            m_host = re.search(r"from\s+([^\s\(]+)", value)
            if m_host and not location:
                location = m_host.group(1)
            m_ip = re.search(r"(\d{1,3}(?:\.\d{1,3}){3})", value)
            if m_ip and not ip:
                ip = m_ip.group(1)
            if not ip:
                m_v6 = re.search(r"([0-9a-fA-F:]{3,})", value)
                if m_v6:
                    ip = m_v6.group(1)

        if ip and location:
            break

    return ip, location


def resolve_geo(ip_address):
    """
    Simple free geo lookup using http://ip-api.com/json/{ip}.
    Returns dict with country, city, region, lat/lon, postal, timezone.
    """
    if not ip_address:
        return None
    try:
        url = f"http://ip-api.com/json/{ip_address}"
        response = requests.get(url, timeout=5)
        data = response.json()
        if data.get("status") == "success":
            return {
                'country': data.get('country'),
                'region': data.get('regionName'),
                'city': data.get('city'),
                'postal': data.get('zip'),
                'latitude': data.get('lat'),
                'longitude': data.get('lon'),
                'timezone': data.get('timezone'),
            }
    except Exception:
        return None
    return None



def extract_company_name(email, name):
    """
    Extract smart company name from email or sender name.
    """
    domain = email.split('@')[1] if '@' in email else ''
    if domain:
        company = domain.split('.')[0].capitalize()
        return f"{company} Company"
    return "Email Contact"
