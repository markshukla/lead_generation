from rest_framework import serializers
from .meta_helpers import build_attachment_preview_url
from .models import WhatsAppContact, WhatsAppMessage, WhatsAppTemplate

class WhatsAppMessageSerializer(serializers.ModelSerializer):
    attachment_url = serializers.SerializerMethodField()
    quoted_message = serializers.SerializerMethodField()

    class Meta:
        model = WhatsAppMessage
        fields = '__all__'
        
    def get_attachment_url(self, obj):
        return build_attachment_preview_url(obj.attachment, request=self.context.get("request"))

    def get_quoted_message(self, obj):
        if obj.reply_to:
            sender_name = "You" if obj.reply_to.direction == 'outbound' else obj.reply_to.contact.name
            return {
                "id": obj.reply_to.id,
                "content": obj.reply_to.content or obj.reply_to.attachment_name or "Media",
                "sender_name": sender_name,
                "direction": obj.reply_to.direction,
            }
        return None

class WhatsAppContactSerializer(serializers.ModelSerializer):
    last_message = serializers.SerializerMethodField()
    last_message_time = serializers.SerializerMethodField()

    last_message_direction = serializers.SerializerMethodField()
    last_message_status = serializers.SerializerMethodField()
    last_message_type = serializers.SerializerMethodField()

    class Meta:
        model = WhatsAppContact
        fields = ['id', 'phone_number', 'name', 'notes', 'unread', 'last_interaction_at', 'last_message', 'last_message_time', 'last_message_direction', 'last_message_status', 'last_message_type', 'candidate']

    def validate_phone_number(self, value):
        # Strip all non-digits (like +, -, spaces) to ensure uniform formatting
        return ''.join(filter(str.isdigit, str(value)))
        
    def get_last_message(self, obj):
        last_msg = obj.messages.order_by('-created_at').first()
        if not last_msg:
            return ""
        if last_msg.message_type == 'image':
            if last_msg.content and last_msg.content not in ['[image message]'] and not last_msg.content.startswith('Sent image:'):
                return last_msg.content
            return "Photo"
        if last_msg.message_type == 'document':
            return last_msg.attachment_name or last_msg.content or "Document"
        if last_msg.message_type == 'video':
            return "Video"
        if last_msg.message_type == 'audio':
            return "Audio"
        return last_msg.content
        
    def get_last_message_time(self, obj):
        last_msg = obj.messages.order_by('-created_at').first()
        return last_msg.created_at if last_msg else obj.last_interaction_at

    def get_last_message_direction(self, obj):
        last_msg = obj.messages.order_by('-created_at').first()
        return last_msg.direction if last_msg else None

    def get_last_message_status(self, obj):
        last_msg = obj.messages.order_by('-created_at').first()
        return last_msg.status if last_msg else None

    def get_last_message_type(self, obj):
        last_msg = obj.messages.order_by('-created_at').first()
        return last_msg.message_type if last_msg else None

class WhatsAppTemplateSerializer(serializers.ModelSerializer):
    body_variables = serializers.ListField(child=serializers.CharField(), required=False, write_only=True)

    class Meta:
        model = WhatsAppTemplate
        fields = '__all__'

    def validate_buttons(self, value):
        if not value:
            return value
        import re
        for idx, btn in enumerate(value):
            if btn.get('type') in ['PHONE_NUMBER', 'PHONE', 'VOICE_CALL']:
                phone = btn.get('phoneNumber') or btn.get('phone_number')
                if phone and not re.match(r'^\+\d{1,15}$', str(phone).strip()):
                    raise serializers.ValidationError(f"Button {idx + 1}: Phone number must include the country code and start with '+' (e.g. +917781911392).")
        return value

    def create(self, validated_data):
        validated_data.pop('body_variables', None)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        validated_data.pop('body_variables', None)
        return super().update(instance, validated_data)
