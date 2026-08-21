import hmac
import hashlib
import logging
import uuid

import requests
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import transaction
from django.http import HttpResponse
from rest_framework import mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .meta_helpers import (
    broadcast_chat_message,
    build_attachment_preview_url,
    build_template_header_component,
    build_template_preview_content,
    parse_json_form_field,
    resolve_mime_type,
    upload_bytes_to_meta,
)
from .models import WhatsAppContact, WhatsAppMessage, WhatsAppTemplate
from .serializers import WhatsAppContactSerializer, WhatsAppMessageSerializer, WhatsAppTemplateSerializer
from .template_services import create_template_on_meta, fetch_meta_templates, sync_meta_templates
from .tasks import (
    process_bulk_whatsapp_messages,
    process_whatsapp_webhook,
    send_whatsapp_media,
    send_whatsapp_template,
    send_whatsapp_text,
)

logger = logging.getLogger(__name__)


def _verify_webhook_subscription(request):
    verify_token = getattr(settings, "WHATSAPP_VERIFY_TOKEN", "lead_gen_secret_token")
    mode = request.query_params.get("hub.mode")
    token = request.query_params.get("hub.verify_token")
    challenge = request.query_params.get("hub.challenge")
    if not mode or not token:
        return HttpResponse("Missing parameters", status=400)
    if mode == "subscribe" and token == verify_token:
        return HttpResponse(challenge, content_type="text/plain", status=200)
    return HttpResponse("Verification token mismatch", status=403)


def _verify_webhook_signature(request) -> bool:
    app_secret = getattr(settings, "WHATSAPP_APP_SECRET", "")
    signature = request.headers.get("X-Hub-Signature-256", "")
    if not app_secret or not signature:
        return True
    expected_signature = "sha256=" + hmac.new(
        app_secret.encode("utf-8"),
        request.body,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected_signature, signature)


def _queue_webhook_payload(request) -> HttpResponse:
    if not _verify_webhook_signature(request):
        logger.warning("Invalid webhook signature")
        return HttpResponse("Invalid Signature", status=403)
    logger.info("whatsapp_webhook_received")
    import json
    print(f"WEBHOOK RECEIVED:\n{json.dumps(request.data, indent=2)}")
    try:
        process_whatsapp_webhook.delay(request.data)
    except Exception:
        logger.exception("whatsapp_webhook_queue_failed")
    return HttpResponse("EVENT_RECEIVED", status=200)


def _parse_template_components(raw_components):
    return parse_json_form_field(raw_components, [])


def _serialize_outbound_message(msg):
    return {
        "id": msg.id,
        "message_id": msg.message_id,
        "direction": msg.direction,
        "type": msg.message_type,
        "content": msg.content,
        "status": msg.status,
        "created_at": msg.created_at.isoformat() if msg.created_at else None,
        "attachment_url": build_attachment_preview_url(msg.attachment),
        "attachment_name": msg.attachment_name,
    }


class WhatsAppWebhookViewSet(viewsets.ViewSet):
    """
    Handle WhatsApp webhooks from Meta.
    """
    permission_classes = [permissions.AllowAny]
    
    @action(detail=False, methods=['get', 'post'], url_path='')
    def webhook(self, request):
        if request.method == 'GET':
            return _verify_webhook_subscription(request)
        try:
            return _queue_webhook_payload(request)
        except Exception as exc:
            logger.error("Error queuing webhook: %s", exc)
            return HttpResponse("EVENT_RECEIVED", status=200)

class WhatsAppContactViewSet(mixins.CreateModelMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    """
    API for managing WhatsApp Contacts (Customers).
    """
    serializer_class = WhatsAppContactSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        from django.db.models import Max, Q
        from django.db.models.functions import Coalesce

        qs = WhatsAppContact.objects.annotate(
            latest_msg_at=Coalesce(Max('messages__created_at'), 'last_interaction_at')
        ).order_by('-latest_msg_at', '-id')
        search = self.request.query_params.get('search', '').strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search) |
                Q(phone_number__icontains=search) |
                Q(messages__content__icontains=search) |
                Q(candidate__user__first_name__icontains=search) |
                Q(candidate__user__last_name__icontains=search) |
                Q(candidate__user__email__icontains=search)
            ).distinct()
        return qs

    @action(detail=False, methods=['get'], url_path='unread_count')
    def unread_count(self, request):
        from django.db.models import Sum
        total_unread = WhatsAppContact.objects.aggregate(total=Sum('unread'))['total'] or 0
        return Response({"unread_count": total_unread})

    @action(detail=False, methods=['post'], url_path='get_or_create_by_phone')
    def get_or_create_by_phone(self, request):
        phone_number = request.data.get('phone_number')
        name = request.data.get('name', 'Candidate')
        candidate_id = request.data.get('candidate')
        if not phone_number:
            return Response({"error": "phone_number is required"}, status=status.HTTP_400_BAD_REQUEST)
        
        phone_str = str(phone_number).replace('+', '')
        contact, created = WhatsAppContact.objects.get_or_create(
            phone_number=phone_str,
            defaults={'name': name}
        )
        
        if candidate_id and not contact.candidate_id:
            contact.candidate_id = candidate_id
            contact.save(update_fields=['candidate_id'])
            
        serializer = self.get_serializer(contact)
        return Response(serializer.data)

    @action(detail=True, methods=['post'], url_path='mark_read')
    def mark_read(self, request, pk=None):
        contact = self.get_object()
        if contact.unread > 0:
            contact.unread = 0
            contact.save(update_fields=['unread'])
        return Response({"status": "success", "unread": 0})


    @action(detail=True, methods=['post'], url_path='send_template')
    def send_template(self, request, pk=None):
        contact = self.get_object()
        template_name = request.data.get('templateName')
        language = request.data.get('languageCode', 'en')
        components = _parse_template_components(request.data.get('components', []))
        file_obj = request.FILES.get('file')

        if not template_name:
            return Response({"error": "templateName is required"}, status=status.HTTP_400_BAD_REQUEST)

        content_text = build_template_preview_content(template_name, language, components)

        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id=f"mock_outbound_{contact.id}_{WhatsAppMessage.objects.count()}",
            direction='outbound',
            message_type='template',
            content=content_text,
            status='queued'
        )

        if file_obj:
            msg.attachment = file_obj
            msg.attachment_name = file_obj.name
            msg.save()

        try:
            transaction.on_commit(
                lambda mid=msg.id, tpl=template_name, lang=language, comp=components: send_whatsapp_template.delay(
                    mid, tpl, lang, comp
                )
            )
        except Exception:
            logger.exception("whatsapp_template_queue_failed message_id=%s", msg.id)

        broadcast_chat_message(
            contact.id,
            msg,
            attachment_url=build_attachment_preview_url(msg.attachment),
            attachment_name=msg.attachment_name,
        )

        return Response({
            "status": "success",
            "message": "Template queued for sending",
            "data": _serialize_outbound_message(msg),
        })

    @action(detail=True, methods=['post'], url_path='send_message')
    def send_message(self, request, pk=None):
        contact = self.get_object()
        text_content = request.data.get('message')

        if not text_content:
            return Response({"error": "Message content is required"}, status=400)
            
        if not hasattr(contact, 'conversation') or not contact.conversation.is_window_active:
            return Response(
                {"error": "The 24-hour customer service window has expired. You must use a Template message."}, 
                status=status.HTTP_400_BAD_REQUEST
            )

        reply_to_id = request.data.get('replyToId') or request.data.get('reply_to_id')

        msg = WhatsAppMessage.objects.create(
            contact=contact,
            direction='outbound',
            message_type='text',
            content=text_content,
            status='queued',
            message_id=f"temp_text_{uuid.uuid4()}",
            reply_to_id=reply_to_id,
        )

        try:
            send_whatsapp_text.delay(msg.id, text_content)
        except Exception:
            logger.exception("whatsapp_text_queue_failed message_id=%s", msg.id)

        broadcast_chat_message(contact.id, msg)

        return Response({
            "status": "success",
            "message": "Message queued for sending",
            "data": WhatsAppMessageSerializer(msg).data,
        })

    @action(detail=True, methods=['post'], url_path='send_media')
    def send_media(self, request, pk=None):
        contact = self.get_object()
        file_obj = request.FILES.get('file')
        
        if not file_obj:
            return Response({"error": "No file uploaded"}, status=400)
            
        if not hasattr(contact, 'conversation') or not contact.conversation.is_window_active:
            return Response(
                {"error": "The 24-hour customer service window has expired. You must use a Template message."}, 
                status=status.HTTP_400_BAD_REQUEST
            )
            
        content_type = file_obj.content_type
        if 'image' in content_type:
            msg_type = 'image'
        elif 'video' in content_type:
            msg_type = 'video'
        elif 'audio' in content_type:
            msg_type = 'audio'
        else:
            msg_type = 'document'
            
        custom_message = request.POST.get('message') or request.data.get('message')
        content = custom_message if custom_message else f"Sent {msg_type}: {file_obj.name}"
        
        msg = WhatsAppMessage.objects.create(
            contact=contact,
            direction='outbound',
            message_type=msg_type,
            attachment=file_obj,
            attachment_name=file_obj.name,
            content=content,
            status='queued',
            message_id=f"temp_media_{uuid.uuid4()}"
        )

        try:
            transaction.on_commit(lambda mid=msg.id: send_whatsapp_media.delay(mid))
        except Exception:
            logger.exception("whatsapp_media_queue_failed message_id=%s", msg.id)

        broadcast_chat_message(
            contact.id,
            msg,
            attachment_url=build_attachment_preview_url(msg.attachment),
            attachment_name=msg.attachment_name,
        )

        return Response({
            "status": "success",
            "message": "Media queued for sending",
            "data": _serialize_outbound_message(msg),
        })


    @action(detail=False, methods=['post'], url_path='bulk_send')
    def bulk_send(self, request):
        candidate_ids = parse_json_form_field(request.data.get('candidate_ids', '[]'), [])
        components = parse_json_form_field(request.data.get('components', '[]'), [])
        template_name = request.data.get('templateName')
        language_code = request.data.get('languageCode', 'en')

        if not template_name:
            return Response({"error": "templateName is required"}, status=status.HTTP_400_BAD_REQUEST)

        if not candidate_ids:
            return Response({"error": "candidate_ids are required"}, status=status.HTTP_400_BAD_REQUEST)

        uploaded_file = request.FILES.get('file')
        if uploaded_file:
            phone_number_id = getattr(settings, 'WHATSAPP_PHONE_NUMBER_ID', None)
            access_token = getattr(settings, 'WHATSAPP_ACCESS_TOKEN', None)
            if not access_token or not phone_number_id:
                return Response({"error": "WhatsApp credentials not configured"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

            file_bytes = uploaded_file.read()
            mime_type = resolve_mime_type(uploaded_file.name, uploaded_file.content_type)
            upload_result, error_msg = upload_bytes_to_meta(
                phone_number_id,
                access_token,
                file_bytes,
                uploaded_file.name,
                mime_type,
            )
            if upload_result is None:
                return Response({"error": error_msg or "Failed to upload media to Meta"}, status=status.HTTP_400_BAD_REQUEST)

            header_component = build_template_header_component(
                upload_result["id"],
                upload_result["component_type"],
                uploaded_file.name if upload_result["component_type"] == "document" else None,
            )
            components.insert(0, header_component)

        temp_file_path = None
        temp_file_name = None
        if uploaded_file:
            uploaded_file.seek(0)
            temp_file_name = uploaded_file.name
            path = f"whatsapp_media_temp/{uploaded_file.name}"
            temp_file_path = default_storage.save(path, ContentFile(uploaded_file.read()))

        try:
            process_bulk_whatsapp_messages.delay(
                candidate_ids, template_name, language_code, components, temp_file_path, temp_file_name
            )
        except Exception:
            logger.exception("whatsapp_bulk_send_queue_failed")
            return Response(
                {"error": "WhatsApp queue is unavailable. Try again later."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response({
            "status": "accepted",
            "message": "Bulk WhatsApp messages queued for sending"
        }, status=status.HTTP_202_ACCEPTED)


class WhatsAppMessageViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """
    API for retrieving WhatsApp messages.
    """
    serializer_class = WhatsAppMessageSerializer
    permission_classes = [IsAuthenticated]
    def get_queryset(self):
        qs = WhatsAppMessage.objects.all().order_by('-created_at')
        contact_id = self.request.query_params.get('contact')
        if contact_id:
            qs = qs.filter(contact_id=contact_id)
        return qs

class WhatsAppTemplateViewSet(viewsets.ModelViewSet):
    """
    API for managing WhatsApp Templates and syncing from Meta.
    """
    queryset = WhatsAppTemplate.objects.filter(is_deleted=False).order_by('-created_at')
    serializer_class = WhatsAppTemplateSerializer
    permission_classes = [IsAuthenticated]

    def create(self, request, *args, **kwargs):
        data_to_serialize = request.data
        if 'data' in request.data and isinstance(request.data['data'], str):
            data_to_serialize = parse_json_form_field(request.data['data'], request.data)
        
        serializer = self.get_serializer(data=data_to_serialize)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        headers = self.get_success_headers(serializer.data)
        return Response(serializer.data, status=status.HTTP_201_CREATED, headers=headers)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        
        data_to_serialize = request.data
        if 'data' in request.data and isinstance(request.data['data'], str):
            data_to_serialize = parse_json_form_field(request.data['data'], request.data)
                
        serializer = self.get_serializer(instance, data=data_to_serialize, partial=partial)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)

        if getattr(instance, '_prefetched_objects_cache', None):
            instance._prefetched_objects_cache = {}

        return Response(serializer.data)

    def perform_create(self, serializer):
        data = serializer.validated_data
        meta_id, template_status = create_template_on_meta(data, self.request)
        if meta_id is None:
            serializer.save(status=template_status)
            return
        serializer.save(meta_template_id=meta_id, status=template_status)

    def perform_destroy(self, instance):
        waba_id = getattr(settings, 'WHATSAPP_WABA_ID', None)
        whatsapp_token = getattr(settings, 'WHATSAPP_ACCESS_TOKEN', None)
        
        if waba_id and whatsapp_token and instance.name:
            url = f"https://graph.facebook.com/v19.0/{waba_id}/message_templates"
            params = {"name": instance.name}
            try:
                response = requests.delete(url, headers={'Authorization': f'Bearer {whatsapp_token}'}, params=params)
                if not response.ok:
                    resp_data = response.json() if response.content else {}
                    error_msg = resp_data.get('error', {}).get('message', 'Failed to delete template from Meta')
                    raise ValidationError(error_msg)
            except ValidationError:
                raise
            except Exception as exc:
                raise ValidationError(str(exc)) from exc
                
        # Soft delete
        instance.is_deleted = True
        instance.save()

    @action(detail=False, methods=['post'])
    def sync_meta(self, request):
        meta_templates, error = fetch_meta_templates()
        if error:
            return Response({"error": error}, status=400)
        synced_count, deleted_count = sync_meta_templates(meta_templates)
        return Response({"success": True, "syncedCount": synced_count, "deletedCount": deleted_count})
