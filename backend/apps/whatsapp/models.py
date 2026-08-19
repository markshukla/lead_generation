from django.db import models
from core.models import BaseModel # Assuming BaseModel provides created_at/updated_at
from core.storage_paths import build_dated_storage_path


def whatsapp_media_upload_path(instance, filename: str) -> str:
    return build_dated_storage_path("whatsapp_media", filename)

class WhatsAppContact(BaseModel):
    phone_number = models.CharField(max_length=20, unique=True, db_index=True)
    name = models.CharField(max_length=255, default="Unknown")
    notes = models.TextField(blank=True, default="")
    last_interaction_at = models.DateTimeField(auto_now_add=True)
    unread = models.IntegerField(default=0)
    
    candidate = models.ForeignKey(
        'candidates.Candidate',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='whatsapp_contacts',
        help_text="Linked Candidate profile"
    )

    def __str__(self):
        return f"{self.name} ({self.phone_number})"

class WhatsAppMessage(BaseModel):
    DIRECTION_CHOICES = (
        ('inbound', 'Inbound'),
        ('outbound', 'Outbound'),
    )
    TYPE_CHOICES = (
        ('text', 'Text'),
        ('image', 'Image'),
        ('document', 'Document'),
        ('audio', 'Audio'),
        ('video', 'Video'),
        ('template', 'Template'),
        ('button', 'Button'),
        ('button_reply', 'Button Reply'),
        ('interactive', 'Interactive'),
        ('unknown', 'Unknown'),
    )
    STATUS_CHOICES = (
        ('queued', 'Queued'),
        ('processing', 'Processing'),
        ('sent', 'Sent'),
        ('delivered', 'Delivered'),
        ('read', 'Read'),
        ('failed', 'Failed'),
        ('received', 'Received'),
    )

    contact = models.ForeignKey(WhatsAppContact, on_delete=models.CASCADE, related_name='messages')
    message_id = models.CharField(max_length=255, unique=True, db_index=True)
    direction = models.CharField(max_length=20, choices=DIRECTION_CHOICES)
    message_type = models.CharField(max_length=20, choices=TYPE_CHOICES, default='text')
    content = models.TextField(blank=True, default="")
    attachment = models.FileField(upload_to=whatsapp_media_upload_path, blank=True, null=True)
    attachment_name = models.CharField(max_length=255, blank=True, default="")
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='received')
    error_reason = models.TextField(blank=True, default="")
    conversation_id = models.CharField(max_length=255, blank=True, default="")
    conversation_category = models.CharField(max_length=50, blank=True, default="")
    reply_to = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='replies')


    def __str__(self):
        return f"{self.direction} - {self.message_type} - {self.status}"

class WhatsAppTemplate(BaseModel):
    meta_template_id = models.CharField(max_length=255, blank=True, default="")
    name = models.CharField(max_length=255)
    category = models.CharField(max_length=100)
    language = models.CharField(max_length=50)
    language_name = models.CharField(max_length=100, default='English (US)')
    
    header_type = models.CharField(max_length=50, default='NONE')
    header_content = models.TextField(blank=True, default='')
    body = models.TextField(default='')
    footer = models.CharField(max_length=255, blank=True, default='')
    buttons = models.JSONField(default=list)
    
    status = models.CharField(max_length=50, default='DRAFT')
    meta_response = models.JSONField(blank=True, null=True)
    
    # Legacy components field
    components = models.JSONField(default=list)
    is_deleted = models.BooleanField(default=False)

    def __str__(self):
        return self.name

from django.utils import timezone

class WhatsAppConversation(BaseModel):
    contact = models.OneToOneField(WhatsAppContact, on_delete=models.CASCADE, related_name='conversation')
    last_inbound_at = models.DateTimeField(null=True, blank=True)
    conversation_expires_at = models.DateTimeField(null=True, blank=True)
    
    @property
    def is_window_active(self):
        if not self.conversation_expires_at:
            return False
        return timezone.now() < self.conversation_expires_at

    def __str__(self):
        status = "Active" if self.is_window_active else "Expired"
        return f"Conversation with {self.contact.phone_number} - {status}"


from django.db.models.signals import post_save
from django.dispatch import receiver

@receiver(post_save, sender=WhatsAppMessage)
def update_contact_last_interaction(sender, instance, created, **kwargs):
    if created and instance.contact_id:
        instance.contact.last_interaction_at = instance.created_at or timezone.now()
        instance.contact.save(update_fields=['last_interaction_at'])

