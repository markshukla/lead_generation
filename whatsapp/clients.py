import logging
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
from django.conf import settings

logger = logging.getLogger(__name__)


class MetaApiError(Exception):
    def __init__(self, message, *, status_code=None, payload=None, response_text=None):
        super().__init__(message)
        self.status_code = status_code
        self.payload = payload
        self.response_text = response_text


class MetaClient:
    def __init__(self, account):
        self.account = account

        self.api_version = getattr(settings, "WHATSAPP_GRAPH_API_VERSION", "v19.0")
        self.base_url = getattr(settings, "WHATSAPP_GRAPH_API_BASE", "https://graph.facebook.com")
        self.request_timeout = getattr(settings, "WHATSAPP_REQUEST_TIMEOUT", 15)
        self.max_retries = getattr(settings, "WHATSAPP_MAX_RETRIES", 0)
        self.backoff_factor = getattr(settings, "WHATSAPP_BACKOFF_FACTOR", 0.5)
        self.retry_status_codes = getattr(settings, "WHATSAPP_RETRY_STATUS_CODES", [429, 500, 502, 503, 504])

        self.api_url = f"{self.base_url}/{self.api_version}/{self.account.phone_number_id}/messages"
        self._session = self._create_session()

    def _create_session(self) -> requests.Session:
        session = requests.Session()

        retry_strategy = Retry(
            total=self.max_retries,
            backoff_factor=self.backoff_factor,
            status_forcelist=self.retry_status_codes,
            allowed_methods=frozenset(["POST"]),  
            raise_on_status=False,
        )
        adapter = HTTPAdapter(max_retries=retry_strategy)
        session.mount("https://", adapter)
        session.mount("http://", adapter)
        return session

    @staticmethod
    def _to_meta_msisdn(e164: str) -> str:
        return "".join(ch for ch in (e164 or "") if ch.isdigit())

    def _get_headers(self) -> dict:
        return {
            "Authorization": f"Bearer {self.account.access_token}",  
            "Content-Type": "application/json",
        }

    def send_text(self, *, to_phone_e164: str, text: str, preview_url: bool = False) -> dict:
        payload = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": self._to_meta_msisdn(to_phone_e164),
            "type": "text",
            "text": {"body": text, "preview_url": preview_url},
        }
        return self._post(payload)

    def _post(self, payload: dict) -> dict:
        try:
            resp = self._session.post(
                self.api_url,
                headers=self._get_headers(),
                json=payload,
                timeout=self.request_timeout,
            )

            if resp.status_code >= 400:
                try:
                    err_json = resp.json()
                except ValueError:
                    err_json = {"error": "Non-JSON response from Meta"}

                logger.error(
                    "Meta API Error | phone_number_id=%s | status=%s | response=%s",
                    self.account.phone_number_id,
                    resp.status_code,
                    resp.text[:200],
                )
                raise MetaApiError(
                    f"Meta API HTTP error {resp.status_code}",
                    status_code=resp.status_code,
                    payload=err_json,
                    response_text=resp.text,
                )

            return resp.json()

        except requests.RequestException as exc:
            logger.exception("Meta API request failed phone_number_id=%s: %s", self.account.phone_number_id, exc)
            raise MetaApiError("Meta API request exception", response_text=str(exc))
