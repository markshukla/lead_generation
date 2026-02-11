from django.db import models
from django.utils.translation import gettext_lazy as _


class WhatsAppMessageType(models.TextChoices):
    TEXT = "text", _("Text")
    IMAGE = "image", _("Image")
    VIDEO = "video", _("Video")
    AUDIO = "audio", _("Audio")
    DOCUMENT = "document", _("Document")
    UNKNOWN = "unknown", _("Unknown")
