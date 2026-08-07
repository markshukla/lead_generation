import hmac
import hashlib
import logging
import os
import tempfile
import uuid

import requests
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.http import HttpResponse
from rest_framework import mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .meta_helpers import (
    broadcast_chat_message,
    build_template_header_component,
    build_template_preview_content,
    parse_json_form_field,
    resolve_mime_type,
    upload_bytes_to_meta,
)
from .models import WhatsAppContact, WhatsAppMessage, WhatsAppTemplate
from .serializers import WhatsAppContactSerializer, WhatsAppMessageSerializer, WhatsAppTemplateSerializer
from .tasks import (
    process_bulk_whatsapp_messages,
    process_whatsapp_webhook,
    send_whatsapp_media,
    send_whatsapp_template,
    send_whatsapp_text,
    upload_media_to_meta_resumable,
)

logger = logging.getLogger(__name__)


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
        "attachment_url": msg.attachment.url if msg.attachment else None,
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
            # Verification challenge from Meta
            verify_token = getattr(settings, 'WHATSAPP_VERIFY_TOKEN', 'lead_gen_secret_token')
            mode = request.query_params.get('hub.mode')
            token = request.query_params.get('hub.verify_token')
            challenge = request.query_params.get('hub.challenge')
            
            if mode and token:
                if mode == 'subscribe' and token == verify_token:
                    # Return challenge exactly as received (as string) to prevent leading zero truncation
                    return HttpResponse(challenge, content_type="text/plain", status=200)
                else:
                    return HttpResponse('Verification token mismatch', status=403)
            return HttpResponse('Missing parameters', status=400)
            
        elif request.method == 'POST':
            # Handle incoming webhook payloads asynchronously via Celery
            try:
                # Webhook Security Verification
                app_secret = getattr(settings, 'WHATSAPP_APP_SECRET', '')
                signature = request.headers.get('X-Hub-Signature-256', '')
                
                if app_secret and signature:
                    expected_signature = 'sha256=' + hmac.new(
                        app_secret.encode('utf-8'),
                        request.body,
                        hashlib.sha256
                    ).hexdigest()
                    if not hmac.compare_digest(expected_signature, signature):
                        logger.warning("Invalid webhook signature")
                        return HttpResponse('Invalid Signature', status=403)
                
                payload = request.data
                logger.info("whatsapp_webhook_received")
                try:
                    process_whatsapp_webhook.delay(payload)
                except Exception:
                    logger.exception("whatsapp_webhook_queue_failed")
                return HttpResponse("EVENT_RECEIVED", status=200)
            except Exception as e:
                logger.error("Error queuing webhook: %s", e)
                return HttpResponse("EVENT_RECEIVED", status=200)

class WhatsAppContactViewSet(mixins.CreateModelMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    """
    API for managing WhatsApp Contacts (Customers).
    """
    queryset = WhatsAppContact.objects.all().order_by('-last_interaction_at')
    serializer_class = WhatsAppContactSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = WhatsAppContact.objects.all().order_by('-last_interaction_at')
        search = self.request.query_params.get('search', '').strip()
        if search:
            from django.db.models import Q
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
        if not phone_number:
            return Response({"error": "phone_number is required"}, status=status.HTTP_400_BAD_REQUEST)
        
        phone_str = str(phone_number).replace('+', '')
        contact, created = WhatsAppContact.objects.get_or_create(
            phone_number=phone_str,
            defaults={'name': name}
        )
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
            send_whatsapp_template.delay(msg.id, template_name, language, components)
        except Exception:
            logger.exception("whatsapp_template_queue_failed message_id=%s", msg.id)

        broadcast_chat_message(
            contact.id,
            msg,
            attachment_url=msg.attachment.url if msg.attachment else None,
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

        msg = WhatsAppMessage.objects.create(
            contact=contact,
            direction='outbound',
            message_type='text',
            content=text_content,
            status='queued',
            message_id=f"temp_text_{uuid.uuid4()}"
        )

        try:
            send_whatsapp_text.delay(msg.id, text_content)
        except Exception:
            logger.exception("whatsapp_text_queue_failed message_id=%s", msg.id)

        broadcast_chat_message(contact.id, msg)

        return Response({
            "status": "success",
            "message": "Message queued for sending",
            "data": {
                "id": msg.id,
                "message_id": msg.message_id,
                "content": msg.content,
                "direction": msg.direction,
                "status": msg.status,
                "created_at": msg.created_at.isoformat() if msg.created_at else None
            }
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
            send_whatsapp_media.delay(msg.id)
        except Exception:
            logger.exception("whatsapp_media_queue_failed message_id=%s", msg.id)

        broadcast_chat_message(
            contact.id,
            msg,
            attachment_url=msg.attachment.url if msg.attachment else None,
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
        qs = WhatsAppMessage.objects.all().order_by('created_at')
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
        waba_id = getattr(settings, 'WHATSAPP_WABA_ID', None)
        whatsapp_token = getattr(settings, 'WHATSAPP_ACCESS_TOKEN', None)

        if not waba_id or not whatsapp_token:
            serializer.save(status='DRAFT')
            return

        data = serializer.validated_data
        request = self.request
        
        components = []
        if data.get('header_type') and data.get('header_type') != 'NONE':
            comp = {"type": "HEADER", "format": data['header_type']}
            if data['header_type'] == 'TEXT':
                comp["text"] = data.get('header_content', '')
            elif data['header_type'] in ['IMAGE', 'VIDEO', 'DOCUMENT']:
                # Handle file upload for media template headers
                if 'file' in request.FILES:
                    uploaded_file = request.FILES['file']
                    try:
                        file_content = uploaded_file.read()
                        file_type = uploaded_file.content_type
                        with tempfile.NamedTemporaryFile(delete=False) as tmp:
                            tmp.write(file_content)
                            tmp_path = tmp.name

                        handle = upload_media_to_meta_resumable(tmp_path, file_type)
                        os.unlink(tmp_path)

                        if handle:
                            comp["example"] = {"header_handle": [handle]}
                        else:
                            raise ValidationError("Failed to upload media sample to Meta.")
                    except ValidationError:
                        raise
                    except Exception as exc:
                        raise ValidationError(f"Error uploading media: {exc}") from exc
                else:
                    # Fallback to header_content (in case of edit/view without changing file, though creation requires it)
                    if data.get('header_content'):
                        comp["example"] = {"header_handle": [data.get('header_content')]}

            components.append(comp)
            
        if data.get('body'):
            body_comp = {"type": "BODY", "text": data['body']}
            if data.get('body_variables'):
                body_comp["example"] = {"body_text": [data['body_variables']]}
            components.append(body_comp)
            
        if data.get('footer'):
            components.append({"type": "FOOTER", "text": data['footer']})
            
        if data.get('buttons'):
            btn_comp = {"type": "BUTTONS", "buttons": []}
            for b in data['buttons']:
                btn_type = b.get('type')
                if btn_type == 'QUICK_REPLY':
                    btn_comp['buttons'].append({"type": "QUICK_REPLY", "text": b['text']})
                elif btn_type in ['PHONE_NUMBER', 'VOICE_CALL']:
                    btn_comp['buttons'].append({"type": "PHONE_NUMBER", "text": b['text'], "phone_number": b.get('phoneNumber', '')})
                elif btn_type == 'URL':
                    btn_comp['buttons'].append({"type": "URL", "text": b['text'], "url": b.get('urlValue', '')})
                elif btn_type == 'COPY_CODE':
                    btn_comp['buttons'].append({"type": "COPY_CODE", "example": b.get('offerCode', 'CODE')})
                elif btn_type in ['FLOW', 'SHARE_CONTACT']:
                    # These might require advanced parameters, skipping or mapping basic for now
                    btn_comp['buttons'].append({"type": btn_type, "text": b['text']})
            if btn_comp['buttons']:
                components.append(btn_comp)
                
        payload = {
            "name": data['name'],
            "language": data['language'],
            "category": data['category'],
            "components": components
        }
        
        url = f"https://graph.facebook.com/v19.0/{waba_id}/message_templates"
        
        response = requests.post(url, headers={'Authorization': f'Bearer {whatsapp_token}', 'Content-Type': 'application/json'}, json=payload)
        
        if not response.ok:
            resp_data = response.json() if response.content else {}
            logger.warning("meta_template_create_failed payload=%s response=%s", payload, resp_data)
            error_dict = resp_data.get('error', {})
            error_msg = error_dict.get('error_user_msg') or error_dict.get('message') or 'Failed to create template on Meta API'
            raise ValidationError(error_msg)
            
        resp_data = response.json()
        meta_id = resp_data.get('id')
        meta_status = resp_data.get('status', 'PENDING').upper()
        status_map = {
            "PENDING": "Pending Approval",
            "APPROVED": "Approved",
            "REJECTED": "Rejected"
        }
        serializer.save(meta_template_id=meta_id, status=status_map.get(meta_status, 'Pending Approval'))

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
        waba_id = getattr(settings, 'WHATSAPP_WABA_ID', None)
        whatsapp_token = getattr(settings, 'WHATSAPP_ACCESS_TOKEN', None)
        
        meta_templates = []
        if not waba_id or not whatsapp_token:
            logger.warning("WABA_ID or WHATSAPP_TOKEN not configured. Syncing local mock templates.")
            meta_templates = [
                {
                    "id": "mock-sync-marketing-followup",
                    "name": "marketing_followup",
                    "category": "MARKETING",
                    "language": "hi_IN",
                    "status": "APPROVED",
                    "components": [
                        {
                            "type": "BODY",
                            "text": "Hello World\nWelcome and congratulations!! This message demonstrates your ability to send a WhatsApp message notification from the Cloud API."
                        }
                    ]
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
                            "text": "Hello World\n\nWelcome and congratulations!! This message demonstrates your ability to send a WhatsApp message notification from the Cloud API, hosted by Meta. Thank you for taking the time to test with us.\n\nWhatsApp Business Platform sample message"
                        }
                    ]
                }
            ]
        else:
            url = f"https://graph.facebook.com/v19.0/{waba_id}/message_templates"
            try:
                response = requests.get(url, headers={'Authorization': f'Bearer {whatsapp_token}'})
                data = response.json()
                if not response.ok or 'data' not in data:
                    return Response({"error": data.get('error', {}).get('message', 'Failed to fetch templates')}, status=400)
                meta_templates = data['data']
            except Exception as e:
                return Response({"error": str(e)}, status=400)
        
        synced_count = 0
        status_map = {
            "PENDING": "Pending Approval",
            "APPROVED": "Approved",
            "REJECTED": "Rejected",
            "FLAGGED": "Rejected",
            "DISABLED": "Rejected",
            "PAUSED": "Rejected"
        }
        
        meta_template_ids_fetched = []
        meta_template_names_fetched = []
        
        for tpl in meta_templates:
            meta_template_ids_fetched.append(str(tpl['id']))
            meta_template_names_fetched.append(tpl['name'])
            
            # Check by meta_template_id or name+language
            existing = WhatsAppTemplate.objects.filter(meta_template_id=str(tpl['id'])).first()
            if not existing:
                existing = WhatsAppTemplate.objects.filter(name=tpl['name'], language=tpl['language']).first()
                
            new_status = status_map.get(str(tpl.get('status')).upper(), "Pending Approval")
            
            if not existing:
                header_type = "NONE"
                header_content = ""
                body_text = ""
                footer_text = ""
                buttons = []
                
                for comp in tpl.get('components', []):
                    c_type = comp.get('type')
                    if c_type == "HEADER":
                        header_type = comp.get('format', 'TEXT')
                        header_content = comp.get('text', '')
                        if not header_content and comp.get('example', {}).get('header_handle'):
                            header_content = comp['example']['header_handle'][0]
                    elif c_type == "BODY":
                        body_text = comp.get('text', '')
                    elif c_type == "FOOTER":
                        footer_text = comp.get('text', '')
                    elif c_type == "BUTTONS":
                        for btn in comp.get('buttons', []):
                            if btn.get('type') == 'QUICK_REPLY':
                                buttons.append({'type': 'QUICK_REPLY', 'text': btn.get('text')})
                            elif btn.get('type') == 'PHONE_NUMBER':
                                buttons.append({'type': 'PHONE', 'text': btn.get('text'), 'phoneNumber': btn.get('phone_number')})
                            elif btn.get('type') == 'URL':
                                url_type = 'DYNAMIC' if btn.get('example') else 'STATIC'
                                buttons.append({'type': 'URL', 'text': btn.get('text'), 'urlValue': btn.get('url'), 'urlType': url_type})

                existing = WhatsAppTemplate(
                    meta_template_id=str(tpl['id']),
                    name=tpl['name'],
                    category=tpl.get('category', 'MARKETING'),
                    language=tpl['language'],
                    language_name=tpl['language'],
                    header_type=header_type,
                    header_content=header_content,
                    body=body_text,
                    footer=footer_text,
                    buttons=buttons,
                    status=new_status,
                    is_deleted=False
                )
                existing.save()
                synced_count += 1
            else:
                updated = False
                if existing.meta_template_id != str(tpl['id']):
                    existing.meta_template_id = str(tpl['id'])
                    updated = True
                if existing.status != new_status:
                    existing.status = new_status
                    updated = True
                if existing.is_deleted:
                    existing.is_deleted = False
                    updated = True
                    
                if updated:
                    existing.save()
                    synced_count += 1
                    
        # Delete local templates that are not present in Meta
        deleted_count = 0
        local_templates = WhatsAppTemplate.objects.filter(is_deleted=False)
        for local_tpl in local_templates:
            if local_tpl.meta_template_id:
                if local_tpl.meta_template_id not in meta_template_ids_fetched:
                    local_tpl.is_deleted = True
                    local_tpl.save()
                    deleted_count += 1
            else:
                if local_tpl.name not in meta_template_names_fetched:
                    local_tpl.is_deleted = True
                    local_tpl.save()
                    deleted_count += 1

        return Response({"success": True, "syncedCount": synced_count, "deletedCount": deleted_count})
