import hashlib
import hmac
import json
import logging

from django.conf import settings
from django.http import HttpResponse, JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods

from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from whatsapp.models import WhatsAppAccount, WhatsAppMessage
from whatsapp.serializers import (
    WhatsAppAccountSerializer,
    WhatsAppMessageDetailSerializer,
    WhatsAppMessageListSerializer,
    WhatsAppSendSerializer,
)
from whatsapp.services.receive import ingest_whatsapp_webhook
from whatsapp.services.send import send_text_message  


logger = logging.getLogger(__name__)


# ----------------------------------------------------------------------
# 1) PUBLIC WEBHOOK (Meta calls this)
# ----------------------------------------------------------------------
def _verify_x_hub_signature_256(raw_body: bytes, signature_header: str) -> bool:
    app_secret = getattr(settings, "META_APP_SECRET", "") or ""
    if not app_secret:
        return True  # dev-friendly: skip if not configured

    if not signature_header or not signature_header.startswith("sha256="):
        return False

    provided = signature_header.split("sha256=", 1)[1].strip()
    expected = hmac.new(
        key=app_secret.encode("utf-8"),
        msg=raw_body,
        digestmod=hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(provided, expected)


@csrf_exempt
@require_http_methods(["GET", "POST"])
def whatsapp_webhook(request):

    # 1) Verification (GET) 
    if request.method == "GET":
        mode = request.GET.get("hub.mode")
        token = request.GET.get("hub.verify_token")
        challenge = request.GET.get("hub.challenge")

        verify_token = getattr(settings, "WHATSAPP_WEBHOOK_VERIFY_TOKEN", "")
        if mode == "subscribe" and token == verify_token:
            return HttpResponse(challenge or "", content_type="text/plain", status=200)

        return HttpResponse("Forbidden", status=403)

    # 2) Event processing (POST)
    raw_body = request.body or b""
    signature = request.headers.get("X-Hub-Signature-256", "")

    if not _verify_x_hub_signature_256(raw_body, signature):
        logger.warning("Invalid Signature on WhatsApp Webhook")
        return HttpResponse("Invalid signature", status=401)

    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except json.JSONDecodeError:
        return HttpResponse("Invalid JSON", status=400)

    try:
        ingest_whatsapp_webhook(payload)
    except Exception:
        logger.exception("WhatsApp webhook ingest failed")
        return JsonResponse({"status": "error_logged"}, status=200)

    return JsonResponse({"status": "received"}, status=200)


# ----------------------------------------------------------------------
# 2) INTERNAL API (Frontend calls this)
# ----------------------------------------------------------------------
class WhatsAppAccountViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = WhatsAppAccount.objects.all()
    serializer_class = WhatsAppAccountSerializer
    permission_classes = [IsAuthenticated]


class WhatsAppMessageViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = WhatsAppMessage.objects.select_related("account").all()
    permission_classes = [IsAuthenticated]

    def get_serializer_class(self):
        if self.action == "retrieve":
            return WhatsAppMessageDetailSerializer
        if self.action == "send":
            return WhatsAppSendSerializer
        return WhatsAppMessageListSerializer

    @action(detail=False, methods=["POST"])
    def send(self, request):
        """
        POST /api/whatsapp/messages/send/
        Body: { "to": "...", "body": "...", "preview_url": false, "account_id": "<optional>" }
        """
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            msg = send_text_message(
                account_id=data.get("account_id"),
                to_phone_e164=data["to"],
                text=data["body"],
                preview_url=data.get("preview_url", False),
            )
        except Exception as exc:
            logger.exception("Send failed")
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(WhatsAppMessageDetailSerializer(msg).data, status=status.HTTP_201_CREATED)
