"""
Outlook / Microsoft Graph API client.

Client-credentials auth + mailbox-scoped endpoints (/users/{mailbox}/...).
"""

from __future__ import annotations

import base64
import logging
import time
from dataclasses import dataclass
from typing import Any, Iterator
from urllib.parse import quote

import requests
from django.conf import settings

from apps.email_sync.constants import (
    GRAPH_API_BASE_URL,
    GRAPH_DELTA_SELECT_FIELDS,
    GRAPH_MAX_RETRIES,
    GRAPH_REQUEST_TIMEOUT,
    GRAPH_RETRYABLE_STATUS_CODES,
)
from apps.email_sync.providers.base import BaseMailProvider
from apps.email_sync.providers.outlook_auth import (
    OutlookAuthenticationError,
    OutlookClientCredentialsAuth,
)
from apps.email_sync.utils.email_identity import get_outlook_inbox_folder

logger = logging.getLogger(__name__)

__all__ = [
    "MicrosoftGraphClient",
    "OutlookAuthenticationError",
    "OutlookGraphAPIError",
    "DeltaTokenExpiredError",
    "DeltaPageResult",
]


class OutlookGraphAPIError(ValueError):
    """Raised when Microsoft Graph returns a non-success response."""


class DeltaTokenExpiredError(OutlookGraphAPIError):
    """Raised when a stored deltaLink is no longer valid (HTTP 410)."""


@dataclass
class DeltaPageResult:
    """One page from a Graph delta sync."""

    messages: list[Any]
    next_link: str | None = None
    delta_link: str | None = None


class MicrosoftGraphClient(BaseMailProvider):
    def __init__(
        self,
        auth: OutlookClientCredentialsAuth | None = None,
        mailbox: str | None = None,
        base_url: str | None = None,
    ):
        self.auth = auth or OutlookClientCredentialsAuth()
        self.mailbox = (mailbox or getattr(settings, "OUTLOOK_MAILBOX", "") or "").strip()
        self.base_url = base_url or getattr(settings, "GRAPH_API_BASE_URL", GRAPH_API_BASE_URL)

    def get_access_token(self) -> str:
        return self.auth.get_access_token()

    def _user_prefix(self) -> str:
        if not self.mailbox:
            raise OutlookAuthenticationError(
                "OUTLOOK_MAILBOX is not configured. Set the shared mailbox UPN or object ID in .env."
            )
        return f"/users/{quote(self.mailbox, safe='@.')}"

    def _request(
        self,
        method: str,
        path: str,
        *,
        headers: dict[str, str] | None = None,
        params: dict | None = None,
        json: dict | None = None,
        expected_status: int | tuple[int, ...] = 200,
    ) -> requests.Response:
        url = f"{self.base_url}/{path.lstrip('/')}"
        expected = (expected_status,) if isinstance(expected_status, int) else expected_status
        last_response: requests.Response | None = None

        for attempt in range(GRAPH_MAX_RETRIES):
            request_headers = {"Authorization": f"Bearer {self.get_access_token()}"}
            if headers:
                request_headers.update(headers)
            try:
                response = requests.request(
                    method,
                    url,
                    headers=request_headers,
                    params=params,
                    json=json,
                    timeout=GRAPH_REQUEST_TIMEOUT,
                )
            except requests.RequestException as exc:
                if attempt >= GRAPH_MAX_RETRIES - 1:
                    raise OutlookGraphAPIError(f"Network error calling Graph API: {exc}") from exc
                time.sleep(2**attempt)
                continue

            last_response = response

            if response.status_code == 401 and attempt == 0:
                logger.warning("Graph returned 401 — invalidating token and retrying once.")
                self.auth.invalidate()
                continue

            if response.status_code == 429:
                retry_after = int(response.headers.get("Retry-After", min(2**attempt, 30)))
                logger.warning("Graph throttled (429). Retrying in %ss.", retry_after)
                time.sleep(retry_after)
                continue

            if response.status_code in GRAPH_RETRYABLE_STATUS_CODES and attempt < GRAPH_MAX_RETRIES - 1:
                time.sleep(2**attempt)
                continue

            if response.status_code in expected:
                return response

            detail = response.text[:500] if response.text else response.reason
            logger.error("Graph API error %s for %s %s: %s", response.status_code, method, path, detail)
            raise OutlookGraphAPIError(
                f"Microsoft Graph API error {response.status_code}: {detail}"
            )

        if last_response is not None:
            detail = last_response.text[:500] if last_response.text else last_response.reason
            raise OutlookGraphAPIError(
                f"Microsoft Graph API error {last_response.status_code}: {detail}"
            )
        raise OutlookGraphAPIError("Microsoft Graph API request failed after retries.")

    def _get(self, path_or_url: str) -> requests.Response:
        """GET with retry/throttle handling. Accepts relative paths or absolute @odata.nextLink URLs."""
        if path_or_url.startswith("http"):
            return self._request_absolute("GET", path_or_url)
        return self._request("GET", path_or_url)

    def _request_absolute(self, method: str, url: str) -> requests.Response:
        last_response: requests.Response | None = None
        for attempt in range(GRAPH_MAX_RETRIES):
            headers = {"Authorization": f"Bearer {self.get_access_token()}"}
            try:
                response = requests.request(
                    method,
                    url,
                    headers=headers,
                    timeout=GRAPH_REQUEST_TIMEOUT,
                )
            except requests.RequestException as exc:
                if attempt >= GRAPH_MAX_RETRIES - 1:
                    raise OutlookGraphAPIError(f"Network error calling Graph API: {exc}") from exc
                time.sleep(2**attempt)
                continue

            last_response = response

            if response.status_code == 401 and attempt == 0:
                self.auth.invalidate()
                continue
            if response.status_code == 429:
                retry_after = int(response.headers.get("Retry-After", min(2**attempt, 30)))
                time.sleep(retry_after)
                continue
            if response.status_code in GRAPH_RETRYABLE_STATUS_CODES and attempt < GRAPH_MAX_RETRIES - 1:
                time.sleep(2**attempt)
                continue
            if response.status_code == 410:
                detail = response.text[:500] if response.text else "Delta token expired"
                raise DeltaTokenExpiredError(
                    f"Microsoft Graph delta token expired (410): {detail}"
                )
            if response.status_code == 200:
                return response

            detail = response.text[:500] if response.text else response.reason
            raise OutlookGraphAPIError(f"Microsoft Graph API error {response.status_code}: {detail}")

        if last_response is not None:
            detail = last_response.text[:500] if last_response.text else last_response.reason
            raise OutlookGraphAPIError(f"Microsoft Graph API error {last_response.status_code}: {detail}")
        raise OutlookGraphAPIError("Microsoft Graph API request failed after retries.")

    def fetch_message_stream(self, folder: str | None = None, max_pages: int | None = None) -> Iterator[Any]:
        select_fields = (
            "internetMessageHeaders,from,toRecipients,ccRecipients,bccRecipients,"
            "subject,body,receivedDateTime,sentDateTime,attachments,id,hasAttachments"
        )
        page_size = getattr(settings, "GRAPH_MESSAGE_PAGE_SIZE", 50)
        base_query = (
            f"?$select={select_fields}&$expand=attachments&$top={page_size}"
            f"&$orderby=receivedDateTime desc"
        )
        folder_id = (folder or get_outlook_inbox_folder()).strip()
        next_target = f"{self._user_prefix()}/mailFolders/{folder_id}/messages{base_query}"
        page = 0

        while next_target:
            if max_pages is not None and page >= int(max_pages):
                break

            response = self._get(next_target)
            payload = response.json()
            for email in payload.get("value", []):
                yield email

            next_target = payload.get("@odata.nextLink") or None
            page += 1

    def _delta_bootstrap_url(self, folder: str, page_size: int) -> str:
        folder_id = (folder or get_outlook_inbox_folder()).strip()
        query = f"?$select={GRAPH_DELTA_SELECT_FIELDS}&$top={page_size}"
        return f"{self._user_prefix()}/mailFolders/{folder_id}/messages/delta{query}"

    def iter_delta_message_pages(
        self,
        folder: str | None = None,
        *,
        delta_link: str | None = None,
        next_link: str | None = None,
        max_pages: int | None = None,
        page_size: int | None = None,
    ) -> Iterator[DeltaPageResult]:
        """
        Iterate Graph delta pages. Yields DeltaPageResult per page.

        Resume order: next_link (mid-round) > delta_link (incremental) > bootstrap URL.
        """
        page_size = page_size or getattr(settings, "OUTLOOK_PAGE_SIZE", 25)
        if next_link:
            target = next_link
        elif delta_link:
            target = delta_link
        else:
            target = self._delta_bootstrap_url(folder, page_size)

        pages_fetched = 0
        while target:
            if max_pages is not None and pages_fetched >= int(max_pages):
                break

            response = self._get(target)
            payload = response.json()
            messages = payload.get("value") or []
            page_delta = payload.get("@odata.deltaLink")
            page_next = payload.get("@odata.nextLink")

            yield DeltaPageResult(
                messages=messages,
                next_link=page_next if not page_delta else None,
                delta_link=page_delta,
            )

            pages_fetched += 1
            if page_delta:
                break
            target = page_next
            if not target:
                break

    def list_message_attachments(self, message_id: str) -> list[dict]:
        """List attachment metadata for a Graph message (no contentBytes)."""
        path = f"{self._user_prefix()}/messages/{message_id}/attachments"
        try:
            logger.info("Attachment list started message_id=%s", message_id)
            response = self._request("GET", path)
            items = response.json().get("value", []) or []
            logger.info(
                "Attachment list completed message_id=%s count=%s",
                message_id,
                len(items),
            )
            return items
        except OutlookGraphAPIError as exc:
            logger.error("Attachment list failed message_id=%s: %s", message_id, exc)
            return []

    def fetch_attachment_bytes(self, message_id: str) -> list[dict]:
        """BaseMailProvider compatibility — returns attachment metadata list."""
        return self.list_message_attachments(message_id)

    def fetch_single_attachment_bytes(self, message_id: str, attachment_id: str) -> bytes | None:
        """Download one fileAttachment's contentBytes from Graph."""
        path = f"{self._user_prefix()}/messages/{message_id}/attachments/{attachment_id}"
        try:
            logger.info(
                "Attachment download started message_id=%s attachment_id=%s",
                message_id,
                attachment_id,
            )
            response = self._request("GET", path)
            data = response.json() or {}
            odata_type = (data.get("@odata.type") or "").lower()
            if "fileattachment" not in odata_type and not data.get("contentBytes"):
                logger.info(
                    "Attachment skipped (non-file) message_id=%s attachment_id=%s type=%s",
                    message_id,
                    attachment_id,
                    odata_type,
                )
                return None

            content_b64 = data.get("contentBytes")
            if not content_b64:
                logger.warning(
                    "Attachment missing contentBytes message_id=%s attachment_id=%s",
                    message_id,
                    attachment_id,
                )
                return None

            file_bytes = base64.b64decode(content_b64)
            logger.info(
                "Attachment download completed message_id=%s attachment_id=%s bytes=%s",
                message_id,
                attachment_id,
                len(file_bytes),
            )
            return file_bytes
        except OutlookGraphAPIError as exc:
            logger.error(
                "Attachment download failed message_id=%s attachment_id=%s: %s",
                message_id,
                attachment_id,
                exc,
            )
            return None
        except Exception as exc:
            logger.exception(
                "Attachment decode failed message_id=%s attachment_id=%s: %s",
                message_id,
                attachment_id,
                exc,
            )
            return None

    def send_mail(
        self,
        message: dict,
        *,
        save_to_sent: bool = True,
        client_request_id: str | None = None,
    ) -> requests.Response:
        """POST /users/{mailbox}/sendMail — returns 202 Accepted."""
        path = f"{self._user_prefix()}/sendMail"
        body = {"message": message, "saveToSentItems": save_to_sent}
        headers = {"client-request-id": client_request_id} if client_request_id else None
        return self._request("POST", path, headers=headers, json=body, expected_status=(200, 202, 204))

    def create_reply_draft(self, graph_message_id: str, *, reply_all: bool = False) -> str:
        action = "createReplyAll" if reply_all else "createReply"
        path = f"{self._user_prefix()}/messages/{graph_message_id}/{action}"
        response = self._request("POST", path, json={}, expected_status=(200, 201))
        return (response.json() or {}).get("id", "")

    def update_message_body(self, graph_message_id: str, *, body_html: str, body_text: str = "") -> None:
        content = body_html or body_text or ""
        content_type = "HTML" if body_html else "Text"
        path = f"{self._user_prefix()}/messages/{graph_message_id}"
        self._request(
            "PATCH",
            path,
            json={"body": {"contentType": content_type, "content": content}},
            expected_status=(200, 204),
        )

    def send_draft(self, graph_message_id: str) -> None:
        path = f"{self._user_prefix()}/messages/{graph_message_id}/send"
        self._request("POST", path, expected_status=(200, 202, 204))

    def post_json(self, path: str, payload: dict, *, expected_status: int = 201) -> bool:
        """Generic Graph POST helper (Teams notifications, future send-mail)."""
        try:
            self._request("POST", path, json=payload, expected_status=expected_status)
            return True
        except (OutlookGraphAPIError, OutlookAuthenticationError) as exc:
            logger.error("Graph POST %s failed: %s", path, exc)
            return False

    def get_json(self, path: str) -> dict:
        response = self._request("GET", path)
        return response.json()
