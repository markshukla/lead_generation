import logging
import requests
from django.conf import settings
from celery import shared_task
from django.db import transaction
from channels.layers import get_channel_layer
from asgiref.sync import async_to_sync
from .models import WhatsAppContact, WhatsAppMessage, WhatsAppTemplate

logger = logging.getLogger(__name__)


def _safe_group_send(group_name: str, message: dict) -> None:
    try:
        channel_layer = get_channel_layer()
        if channel_layer is None:
            return
        async_to_sync(channel_layer.group_send)(group_name, message)
    except Exception:
        logger.exception("whatsapp_task_channel_broadcast_failed group=%s", group_name)


@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=True, max_retries=3)
def send_whatsapp_template(self, message_id, template_name, language_code, components):
    """
    Sends a WhatsApp template message using Meta Cloud API.
    """
    try:
        msg = WhatsAppMessage.objects.get(id=message_id)
        msg.status = 'processing'
        msg.save()
        contact = msg.contact
        
        phone_number_id = getattr(settings, 'WHATSAPP_PHONE_NUMBER_ID', None)
        access_token = getattr(settings, 'WHATSAPP_ACCESS_TOKEN', None)
        
        if not phone_number_id or not access_token:
            msg.status = 'failed'
            msg.error_reason = 'WhatsApp API credentials not configured.'
            msg.save()
            logger.error("Missing WhatsApp API credentials.")
            return

        url = f"https://graph.facebook.com/v17.0/{phone_number_id}/messages"
        headers = {
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
        }
        
        payload = {
            "messaging_product": "whatsapp",
            "to": contact.phone_number.replace("+", ""),
            "type": "template",
            "template": {
                "name": template_name,
                "language": {
                    "code": language_code
                },
                "components": components
            }
        }
        
        # Check if media header is already present
        has_media_header = any(c.get('type') == 'header' for c in components)
        
        # Upload media if attachment exists and no header was passed
        if msg.attachment and not has_media_header:
            media_url = f"https://graph.facebook.com/v17.0/{phone_number_id}/media"
            with msg.attachment.open('rb') as f:
                media_payload = {
                    'messaging_product': (None, 'whatsapp')
                }
                import mimetypes
                mime_type, _ = mimetypes.guess_type(msg.attachment_name or msg.attachment.name)
                if not mime_type:
                    mime_type = 'application/octet-stream'
                elif mime_type.startswith('text/') and mime_type != 'text/plain':
                    mime_type = 'text/plain'
                    
                files = {
                    'file': (msg.attachment_name or 'file', f, mime_type)
                }
                
                upload_response = requests.post(media_url, headers={"Authorization": f"Bearer {access_token}"}, data=media_payload, files=files)
                upload_data = upload_response.json()
                
            if upload_response.status_code in [200, 201] and 'id' in upload_data:
                meta_media_id = upload_data['id']
                
                media_component_type = 'document'
                if mime_type.startswith('image/'):
                    media_component_type = 'image'
                elif mime_type.startswith('video/'):
                    media_component_type = 'video'

                header_component = {
                    "type": "header",
                    "parameters": [
                        {
                            "type": media_component_type,
                            media_component_type: {
                                "id": meta_media_id
                            }
                        }
                    ]
                }
                
                if media_component_type == 'document' and msg.attachment_name:
                    header_component["parameters"][0][media_component_type]["filename"] = msg.attachment_name
                
                components.insert(0, header_component)
                payload["template"]["components"] = components
            else:
                error_msg = upload_data.get('error', {}).get('message', 'Failed to upload media for template')
                msg.status = 'failed'
                msg.error_reason = error_msg
                msg.save()
                logger.error(f"Meta Media Upload Error: {error_msg}")
                # Broadcast failure
                channel_layer = get_channel_layer()
                async_to_sync(channel_layer.group_send)(
                    f"whatsapp_{contact.id}",
                    {"type": "message_status_update", "message": {"id": msg.id, "message_id": msg.message_id, "status": msg.status, "error_reason": msg.error_reason}}
                )
                return
        
        response = requests.post(url, headers=headers, json=payload)
        response_data = response.json()
        
        if response.status_code in [200, 201]:
            # Successfully queued by Meta
            meta_message_id = response_data.get('messages', [{}])[0].get('id')
            if meta_message_id:
                msg.message_id = meta_message_id
            msg.status = 'sent'
            msg.save()
        else:
            error_msg = response_data.get('error', {}).get('message', 'Unknown error')
            msg.status = 'failed'
            msg.error_reason = error_msg
            msg.save()
            logger.error(f"Meta API Error: {error_msg}")
            
        # Broadcast status update
        channel_layer = get_channel_layer()
        async_to_sync(channel_layer.group_send)(
            f"whatsapp_{contact.id}",
            {
                "type": "message_status_update",
                "message": {
                    "id": msg.id,
                    "message_id": msg.message_id,
                    "status": msg.status,
                    "error_reason": msg.error_reason
                }
            }
        )

    except WhatsAppMessage.DoesNotExist:
        logger.error(f"WhatsAppMessage {message_id} not found.")
    except Exception as e:
        logger.error(f"Error sending WhatsApp template: {str(e)}")
        if self.request.retries == self.max_retries:
            try:
                msg = WhatsAppMessage.objects.get(id=message_id)
                msg.status = 'failed'
                msg.error_reason = f"Max retries reached. Last error: {str(e)}"
                msg.save()
                channel_layer = get_channel_layer()
                async_to_sync(channel_layer.group_send)(
                    f"whatsapp_{msg.contact.id}",
                    {"type": "message_status_update", "message": {"id": msg.id, "message_id": msg.message_id, "status": msg.status, "error_reason": msg.error_reason}}
                )
            except: pass
        raise

@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=True, max_retries=3)
def send_whatsapp_text(self, message_id, text_content):
    """
    Sends a regular WhatsApp text message.
    Note: Can only be sent within 24 hours of customer's last message.
    """
    try:
        msg = WhatsAppMessage.objects.get(id=message_id)
        msg.status = 'processing'
        msg.save()
        contact = msg.contact
        
        phone_number_id = getattr(settings, 'WHATSAPP_PHONE_NUMBER_ID', None)
        access_token = getattr(settings, 'WHATSAPP_ACCESS_TOKEN', None)
        
        if not phone_number_id or not access_token:
            msg.status = 'failed'
            msg.error_reason = 'WhatsApp API credentials not configured.'
            msg.save()
            return

        url = f"https://graph.facebook.com/v17.0/{phone_number_id}/messages"
        headers = {
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
        }
        
        payload = {
            "messaging_product": "whatsapp",
            "to": contact.phone_number,
            "type": "text",
            "text": {
                "body": text_content
            }
        }
        
        response = requests.post(url, headers=headers, json=payload)
        response_data = response.json()
        
        if response.status_code in [200, 201]:
            meta_message_id = response_data.get('messages', [{}])[0].get('id')
            if meta_message_id:
                msg.message_id = meta_message_id
            msg.status = 'sent'
            msg.save()
        else:
            error_msg = response_data.get('error', {}).get('message', 'Unknown error')
            msg.status = 'failed'
            msg.error_reason = error_msg
            msg.save()
            
        channel_layer = get_channel_layer()
        async_to_sync(channel_layer.group_send)(
            f"whatsapp_{contact.id}",
            {
                "type": "message_status_update",
                "message": {
                    "id": msg.id,
                    "message_id": msg.message_id,
                    "status": msg.status,
                    "error_reason": msg.error_reason
                }
            }
        )

    except WhatsAppMessage.DoesNotExist:
        logger.error(f"WhatsAppMessage {message_id} not found.")
    except Exception as e:
        logger.error(f"Error sending WhatsApp text: {str(e)}")
        if self.request.retries == self.max_retries:
            try:
                msg = WhatsAppMessage.objects.get(id=message_id)
                msg.status = 'failed'
                msg.error_reason = f"Max retries reached. Last error: {str(e)}"
                msg.save()
                channel_layer = get_channel_layer()
                async_to_sync(channel_layer.group_send)(
                    f"whatsapp_{msg.contact.id}",
                    {"type": "message_status_update", "message": {"id": msg.id, "message_id": msg.message_id, "status": msg.status, "error_reason": msg.error_reason}}
                )
            except: pass
        raise

@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=True, max_retries=3)
def send_whatsapp_media(self, message_id):
    """
    Sends a media attachment (image, document, video, etc) via WhatsApp API.
    """
    try:
        msg = WhatsAppMessage.objects.get(id=message_id)
        msg.status = 'processing'
        msg.save()
        contact = msg.contact
        
        phone_number_id = getattr(settings, 'WHATSAPP_PHONE_NUMBER_ID', None)
        access_token = getattr(settings, 'WHATSAPP_ACCESS_TOKEN', None)
        
        if not phone_number_id or not access_token:
            msg.status = 'failed'
            msg.error_reason = 'WhatsApp API credentials not configured.'
            msg.save()
            return

        if not msg.attachment:
            msg.status = 'failed'
            msg.error_reason = 'No attachment found for this message.'
            msg.save()
            return

        url = f"https://graph.facebook.com/v17.0/{phone_number_id}/messages"
        media_url = f"https://graph.facebook.com/v17.0/{phone_number_id}/media"
        headers = {
            "Authorization": f"Bearer {access_token}"
        }
        
        # 1. Upload Media to Meta
        with msg.attachment.open('rb') as f:
            media_payload = {
                'messaging_product': (None, 'whatsapp')
            }
            import mimetypes
            mime_type, _ = mimetypes.guess_type(msg.attachment_name or msg.attachment.name)
            if not mime_type:
                mime_type = 'application/octet-stream'
            elif mime_type.startswith('text/') and mime_type != 'text/plain':
                mime_type = 'text/plain'
                
            files = {
                'file': (msg.attachment_name or 'file', f, mime_type)
            }
            
            upload_response = requests.post(media_url, headers=headers, data=media_payload, files=files)
            upload_data = upload_response.json()
            
        if upload_response.status_code not in [200, 201] or 'id' not in upload_data:
            msg.status = 'failed'
            msg.error_reason = upload_data.get('error', {}).get('message', 'Failed to upload media to Meta')
            msg.save()
            return
            
        meta_media_id = upload_data['id']
        
        # 2. Send Message using Media ID
        payload = {
            "messaging_product": "whatsapp",
            "to": contact.phone_number,
            "type": msg.message_type,
        }
        
        media_object = {
            "id": meta_media_id
        }
        
        if msg.message_type == 'document' and msg.attachment_name:
            media_object["filename"] = msg.attachment_name
            
        # Add caption if it's not the auto-generated default
        if msg.content and not msg.content.startswith(f"Sent {msg.message_type}:"):
            media_object["caption"] = msg.content
            
        payload[msg.message_type] = media_object
        
        # Add content-type json for the final message request
        headers["Content-Type"] = "application/json"
        
        response = requests.post(url, headers=headers, json=payload)
        response_data = response.json()
        
        if response.status_code in [200, 201]:
            meta_message_id = response_data.get('messages', [{}])[0].get('id')
            if meta_message_id:
                msg.message_id = meta_message_id
            msg.status = 'sent'
            msg.save()
        else:
            error_msg = response_data.get('error', {}).get('message', 'Unknown error')
            msg.status = 'failed'
            msg.error_reason = error_msg
            msg.save()
            
        channel_layer = get_channel_layer()
        async_to_sync(channel_layer.group_send)(
            f"whatsapp_{contact.id}",
            {
                "type": "message_status_update",
                "message": {
                    "id": msg.id,
                    "message_id": msg.message_id,
                    "status": msg.status,
                    "error_reason": msg.error_reason
                }
            }
        )

    except WhatsAppMessage.DoesNotExist:
        logger.error(f"WhatsAppMessage {message_id} not found.")
    except Exception as e:
        logger.error(f"Error sending WhatsApp media: {str(e)}")
        if self.request.retries == self.max_retries:
            try:
                msg = WhatsAppMessage.objects.get(id=message_id)
                msg.status = 'failed'
                msg.error_reason = f"Max retries reached. Last error: {str(e)}"
                msg.save()
                
                channel_layer = get_channel_layer()
                from asgiref.sync import async_to_sync
                async_to_sync(channel_layer.group_send)(
                    f"whatsapp_{msg.contact.id}",
                    {
                        "type": "message_status_update",
                        "message": {
                            "id": msg.id,
                            "message_id": msg.message_id,
                            "status": msg.status,
                            "error_reason": msg.error_reason
                        }
                    }
                )
            except Exception:
                pass
        raise

@shared_task
def process_whatsapp_webhook(payload):
    """
    Process incoming Meta WhatsApp webhook payload.
    Expected to handle: message, delivered, read, failed, template status, conversation status.
    """
    try:
        if 'entry' not in payload:
            return

        for entry in payload['entry']:
            for change in entry.get('changes', []):
                value = change.get('value', {})
                
                # Handle incoming messages
                if 'messages' in value:
                    for message in value['messages']:
                        process_incoming_message(value, message)
                
                # Handle message statuses (delivered, read, failed, etc.)
                if 'statuses' in value:
                    for status in value['statuses']:
                        process_message_status(status)
                        
                # Handle template status updates
                if change.get('field') == 'message_template_status_update':
                    process_template_status(value)

    except Exception as e:
        logger.error(f"Error processing WhatsApp webhook: {str(e)}")

def process_incoming_message(value, message_data):
    # Extract contact info
    contacts = value.get('contacts', [])
    contact_name = "Unknown"
    if contacts:
        contact_name = contacts[0].get('profile', {}).get('name', "Unknown")
        
    phone_number = message_data.get('from')
    message_id = message_data.get('id')
    msg_type = message_data.get('type', 'text')
    
    # Get message content based on type
    content = ""
    if msg_type == 'text':
        content = message_data.get('text', {}).get('body', "")
    elif msg_type == 'button':
        content = message_data.get('button', {}).get('text', "")
    elif msg_type == 'interactive':
        interactive = message_data.get('interactive', {})
        interactive_type = interactive.get('type')
        if interactive_type == 'button_reply':
            content = interactive.get('button_reply', {}).get('title', "")
        elif interactive_type == 'list_reply':
            content = interactive.get('list_reply', {}).get('title', "")
    else:
        # Handle media
        media_id = message_data.get(msg_type, {}).get('id')
        mime_type = message_data.get(msg_type, {}).get('mime_type', '')
        caption = message_data.get(msg_type, {}).get('caption', '')
        content = caption if caption else f"[{msg_type} message]"

    with transaction.atomic():
        # Clean phone number (strip '+', spaces, etc. so it perfectly matches)
        clean_phone = ''.join(filter(str.isdigit, str(phone_number)))
        
        contact, _ = WhatsAppContact.objects.get_or_create(
            phone_number=clean_phone,
            defaults={'name': contact_name}
        )
        
        # Update name if changed
        if contact.name != contact_name and contact_name != "Unknown":
            contact.name = contact_name
        
        contact.unread += 1
        contact.save()

        msg, created = WhatsAppMessage.objects.get_or_create(
            message_id=message_id,
            defaults={
                'contact': contact,
                'direction': 'inbound',
                'message_type': msg_type,
                'content': content,
                'status': 'received'
            }
        )

        if created and msg_type in ['image', 'document', 'video', 'audio', 'sticker'] and media_id:
            # Download media asynchronously
            from .tasks import download_whatsapp_media
            download_whatsapp_media.delay(msg.id, media_id, mime_type)
        if created:
            # Update 24-hour conversation window
            from django.utils import timezone
            from datetime import timedelta
            from .models import WhatsAppConversation
            
            now = timezone.now()
            conversation, _ = WhatsAppConversation.objects.get_or_create(contact=contact)
            conversation.last_inbound_at = now
            conversation.conversation_expires_at = now + timedelta(hours=24)
            conversation.save()

            # Broadcast via Channels
            channel_layer = get_channel_layer()
            async_to_sync(channel_layer.group_send)(
                f"whatsapp_{contact.id}",
                {
                    "type": "chat_message",
                    "message": {
                        "id": msg.id,
                        "message_id": msg.message_id,
                        "direction": msg.direction,
                        "type": msg.message_type,
                        "content": msg.content,
                        "status": msg.status,
                        "created_at": msg.created_at.isoformat() if msg.created_at else None
                    }
                }
            )

def process_message_status(status_data):
    message_id = status_data.get('id')
    status = status_data.get('status')
    
    conversation = status_data.get('conversation', {})
    conversation_id = conversation.get('id')
    
    pricing = status_data.get('pricing', {})
    conversation_category = pricing.get('category')
    
    try:
        msg = WhatsAppMessage.objects.get(message_id=message_id)
        
        # Webhook idempotency / duplicate protection
        if msg.status == status:
            logger.info(f"Duplicate webhook status '{status}' for message {message_id} ignored.")
            return
            
        msg.status = status
        
        if conversation_id:
            msg.conversation_id = conversation_id
        if conversation_category:
            msg.conversation_category = conversation_category
        
        if status == 'failed':
            errors = status_data.get('errors', [])
            if errors:
                msg.error_reason = errors[0].get('message', 'Unknown error')
                
        msg.save()
        
        # Broadcast status update
        channel_layer = get_channel_layer()
        async_to_sync(channel_layer.group_send)(
            f"whatsapp_{msg.contact.id}",
            {
                "type": "message_status_update",
                "message": {
                    "id": msg.id,
                    "message_id": msg.message_id,
                    "status": msg.status,
                    "error_reason": msg.error_reason
                }
            }
        )
    except WhatsAppMessage.DoesNotExist:
        logger.warning(f"Status update for unknown message: {message_id}")

def process_template_status(status_data):
    template_name = status_data.get('message_template_name')
    event = status_data.get('event')
    language = status_data.get('message_template_language')
    
    if template_name and event:
        try:
            templates = WhatsAppTemplate.objects.filter(name=template_name)
            if language:
                templates = templates.filter(language=language)
            
            for template in templates:
                template.status = event
                template.save()
        except Exception as e:
            logger.error(f"Error updating template status: {str(e)}")

@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=True, max_retries=3)
def download_whatsapp_media(self, message_id, media_id, mime_type):
    from django.core.files.base import ContentFile
    import mimetypes
    try:
        msg = WhatsAppMessage.objects.get(id=message_id)
        access_token = getattr(settings, 'WHATSAPP_ACCESS_TOKEN', None)
        if not access_token:
            return
            
        # Get media URL
        url_res = requests.get(
            f"https://graph.facebook.com/v19.0/{media_id}",
            headers={"Authorization": f"Bearer {access_token}"}
        )
        if not url_res.ok:
            logger.error(f"Failed to get media URL for {media_id}")
            return
            
        media_url = url_res.json().get('url')
        if not media_url:
            return
            
        # Download media
        media_res = requests.get(
            media_url,
            headers={"Authorization": f"Bearer {access_token}"}
        )
        if media_res.ok:
            ext = mimetypes.guess_extension(mime_type) or '.bin'
            file_name = f"{media_id}{ext}"
            msg.attachment.save(file_name, ContentFile(media_res.content), save=True)
            msg.attachment_name = file_name
            msg.save()
            
            # Broadcast the updated message with attachment URL
            channel_layer = get_channel_layer()
            async_to_sync(channel_layer.group_send)(
                f"whatsapp_{msg.contact.id}",
                {
                    "type": "chat_message",
                    "message": {
                        "id": msg.id,
                        "message_id": msg.message_id,
                        "direction": msg.direction,
                        "type": msg.message_type,
                        "content": msg.content,
                        "status": msg.status,
                        "attachment_url": msg.attachment.url if msg.attachment else None,
                        "attachment_name": msg.attachment_name,
                        "created_at": msg.created_at.isoformat() if msg.created_at else None
                    }
                }
            )
    except Exception as e:
        logger.error(f"Error downloading media: {e}")
        raise

@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=True, max_retries=3)
def send_whatsapp_interactive(self, message_id, interactive_data):
    try:
        msg = WhatsAppMessage.objects.get(id=message_id)
        msg.status = 'processing'
        msg.save()
        contact = msg.contact
        
        phone_number_id = getattr(settings, 'WHATSAPP_PHONE_NUMBER_ID', None)
        access_token = getattr(settings, 'WHATSAPP_ACCESS_TOKEN', None)
        
        if not phone_number_id or not access_token:
            msg.status = 'failed'
            msg.error_reason = 'WhatsApp API credentials not configured.'
            msg.save()
            return

        url = f"https://graph.facebook.com/v19.0/{phone_number_id}/messages"
        headers = {
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
        }
        
        payload = {
            "messaging_product": "whatsapp",
            "to": contact.phone_number,
            "type": "interactive",
            "interactive": interactive_data
        }
        
        response = requests.post(url, headers=headers, json=payload)
        response_data = response.json()
        
        if response.status_code in [200, 201]:
            meta_message_id = response_data.get('messages', [{}])[0].get('id')
            if meta_message_id:
                msg.message_id = meta_message_id
            msg.status = 'sent'
            msg.save()
        else:
            error_msg = response_data.get('error', {}).get('message', 'Unknown error')
            msg.status = 'failed'
            msg.error_reason = error_msg
            msg.save()
            
        channel_layer = get_channel_layer()
        async_to_sync(channel_layer.group_send)(
            f"whatsapp_{contact.id}",
            {
                "type": "message_status_update",
                "message": {
                    "id": msg.id,
                    "message_id": msg.message_id,
                    "status": msg.status,
                    "error_reason": msg.error_reason
                }
            }
        )

    except Exception as e:
        logger.error(f"Error sending interactive message: {e}")
        raise


import requests
from django.conf import settings
import logging

logger = logging.getLogger(__name__)

def upload_media_to_meta_resumable(file_path, mime_type):
    """
    Uploads a file to Meta using the Resumable Upload API.
    Required for WhatsApp template media headers.
    """
    app_id = getattr(settings, 'FACEBOOK_APP_ID', None)
    if not app_id:
        # Fallback to WABA ID if APP_ID is not configured, though Meta docs specify APP_ID
        app_id = getattr(settings, 'WHATSAPP_WABA_ID', None)
        
    whatsapp_token = getattr(settings, 'WHATSAPP_ACCESS_TOKEN', None) or getattr(settings, 'WHATSAPP_TOKEN', None)
    
    if not app_id or not whatsapp_token:
        logger.error("Missing FACEBOOK_APP_ID or WHATSAPP_ACCESS_TOKEN for media upload.")
        return None
        
    import os
    file_size = os.path.getsize(file_path)
    
    # Step 1: Create upload session
    session_url = f"https://graph.facebook.com/v19.0/{app_id}/uploads"
    params = {
        "file_length": file_size,
        "file_type": mime_type,
        "access_token": whatsapp_token
    }
    
    try:
        session_res = requests.post(session_url, params=params)
        if not session_res.ok:
            logger.error(f"Failed to create upload session: {session_res.text}")
            return None
            
        session_id = session_res.json().get('id')
        if not session_id:
            return None
            
        # Step 2: Upload file data
        upload_url = f"https://graph.facebook.com/v19.0/{session_id}"
        headers = {
            "Authorization": f"OAuth {whatsapp_token}",
            "file_offset": "0"
        }
        
        with open(file_path, 'rb') as f:
            upload_res = requests.post(upload_url, headers=headers, data=f)
            
        if not upload_res.ok:
            logger.error(f"Failed to upload file data: {upload_res.text}")
            return None
            
        return upload_res.json().get('h')  # Return the handle
    except Exception as e:
        logger.error(f"Error in resumable upload: {str(e)}")
        return None

@shared_task
def process_bulk_whatsapp_messages(candidate_ids, template_name, language_code, components, temp_file_path=None, temp_file_name=None):
    """
    Process bulk sending of WhatsApp templates to a list of candidates.
    """
    from apps.candidates.models import Candidate
    from apps.whatsapp.models import WhatsAppContact, WhatsAppMessage
    from django.core.files.storage import default_storage
    from django.core.files.base import ContentFile
    import uuid
    import time
    
    file_content = None
    if temp_file_path and default_storage.exists(temp_file_path):
        with default_storage.open(temp_file_path, 'rb') as f:
            file_content = f.read()

    candidates = Candidate.objects.filter(id__in=candidate_ids)
    
    for candidate in candidates:
        if not candidate.phone:
            continue
            
        # Get or create WhatsApp contact
        phone_str = str(candidate.phone).replace('+', '')
        contact, created = WhatsAppContact.objects.get_or_create(
            phone_number=phone_str,
            defaults={
                'name': candidate.full_name,
            }
        )
        
        # Create message record
        msg = WhatsAppMessage.objects.create(
            contact=contact,
            message_id=str(uuid.uuid4()),
            direction='outbound',
            message_type='template',
            status='queued'
        )
        
        import copy
        candidate_components = copy.deepcopy(components) if components else []
        
        # Perform placeholder replacements
        for comp in candidate_components:
            if comp.get('type') == 'body':
                for param in comp.get('parameters', []):
                    if param.get('type') == 'text' and param.get('text'):
                        text_val = param['text']
                        if '{first_name}' in text_val:
                            first_name = candidate.full_name.split(' ')[0] if candidate.full_name else 'Candidate'
                            text_val = text_val.replace('{first_name}', first_name)
                        if '{full_name}' in text_val:
                            text_val = text_val.replace('{full_name}', candidate.full_name or 'Candidate')
                        if '{company}' in text_val:
                            company = candidate.company.name if candidate.company else 'your company'
                            text_val = text_val.replace('{company}', company)
                        if '{email}' in text_val:
                            text_val = text_val.replace('{email}', candidate.email or '')
                        param['text'] = text_val
                        
        # Determine content text for preview by fetching the real template
        from apps.whatsapp.models import WhatsAppTemplate
        content_text = f"Template: {template_name}"
        try:
            template_obj = WhatsAppTemplate.objects.filter(name=template_name, language=language_code).first()
            if not template_obj:
                template_obj = WhatsAppTemplate.objects.filter(name=template_name).first()
                
            if template_obj and template_obj.body:
                body_text = template_obj.body
                
                # Replace variables {{1}}, {{2}} with parameter values
                for comp in candidate_components:
                    if comp.get('type') == 'body':
                        params = comp.get('parameters', [])
                        import json
                        for i, param in enumerate(params):
                            param_name = param.get('parameter_name') or str(i + 1)
                            placeholder = f"{{{{{param_name}}}}}" # generates {{name}} or {{1}}
                            param_value = param.get('text', '')
                            body_text = body_text.replace(placeholder, str(param_value))
                            
                # Construct full template text including header and footer
                full_text = []
                if template_obj.header_content and template_obj.header_type == 'TEXT':
                    full_text.append(f"*{template_obj.header_content}*")
                    
                full_text.append(body_text)
                
                if template_obj.footer:
                    full_text.append(f"_{template_obj.footer}_")
                    
                if template_obj.buttons:
                    try:
                        import json
                        buttons = template_obj.buttons if isinstance(template_obj.buttons, list) else json.loads(template_obj.buttons)
                        btn_texts = []
                        for btn in buttons:
                            btn_text = btn.get('text', '')
                            if btn_text:
                                btn_texts.append(f"[{btn_text}]")
                        if btn_texts:
                            full_text.append(" ".join(btn_texts))
                            
                        # Format URLs and Phone numbers nicely for preview
                        for btn in buttons:
                            if btn.get('type') == 'URL':
                                full_text.append(f"🔗 {btn.get('text')}: {btn.get('urlValue', btn.get('url', ''))}")
                            elif btn.get('type') in ['PHONE', 'PHONE_NUMBER']:
                                full_text.append(f"📞 {btn.get('text')}: {btn.get('phoneNumber', btn.get('phone_number', ''))}")
                    except:
                        pass
                        
                content_text = "\n\n".join(full_text)
        except Exception as e:
            logger.error(f"Error resolving template preview in bulk: {e}")

        msg.content = content_text
        if file_content and temp_file_name:
            msg.attachment.save(temp_file_name, ContentFile(file_content), save=False)
            msg.attachment_name = temp_file_name
        msg.save()

        # Queue individual sending task
        send_whatsapp_template.delay(msg.id, template_name, language_code, candidate_components)
        
    # Cleanup temporary file
    if temp_file_path and default_storage.exists(temp_file_path):
        default_storage.delete(temp_file_path)
